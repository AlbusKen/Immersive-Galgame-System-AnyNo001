// 生存版幸存者系统纯函数引擎（设计第 10 节 / 计划第 13 节）。
// 严禁导入 visual、host、core；状态完全由回合日志重放得出，分支回退天然一致。

import { isSurvivalGhostRecord } from '../data/shujuku/record-model.js';
import { activeSquadIds } from './camp-presence.js';
import { resolveCampResourceId } from './camp-resources.js';
import { readMorale } from './morale.js';
import { createSeededRng } from './seeded-rng.js';
import {
    FAVOR_DROP_DAILY_MAX,
    favorTierLimits,
    stageOf,
} from '../scene/stats/stat-favor.js';
import { getOccupationProfileTemplate } from './protagonist-profile.js';
import { allyTacticalPassives } from './specialty-bonuses.js';
import { buildTuku1TransitionKit, buildWastelandV1Kit, buildWastelandV2Kit, buildWastelandV3Kit } from './sprite/kits.js';
import { describeSpriteRecipe, inferGenderFromText, normalizeSpriteGender, rollRecipe, sanitizeRecipeGender } from './sprite/recipe.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { hasCornerstone } from './camp-orders.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { ensureSurvivorVitals, getSurvivorVitalTier, adjustSurvivorVitals } from './survivor-vitals.js';
export { resolveCampResourceId, ensureSurvivorVitals, getSurvivorVitalTier, adjustSurvivorVitals };

const cachedSpriteKits = new Map();
export function getSpriteKitById(kitId = 'wasteland-v3') {
    if (!cachedSpriteKits.has(kitId)) {
        const build = kitId === 'wasteland-v1' ? buildWastelandV1Kit
            : kitId === 'wasteland-v2' ? buildWastelandV2Kit
            : kitId === 'wasteland-v3' ? buildWastelandV3Kit
            : kitId === 'tuku1-transition' ? buildTuku1TransitionKit : null;
        if (!build) return null;
        cachedSpriteKits.set(kitId, build());
    }
    return cachedSpriteKits.get(kitId);
}

// 回放只掌握内置清单。外部套件保留原部件，由已加载该套件的编辑器和 Provider 校验。
function setSurvivorSprite(surv, recipe, gender) {
    const target = normalizeSpriteGender(gender) || normalizeSpriteGender(recipe?.gender);
    const kit = getSpriteKitById(recipe?.kitId);
    surv.recipe = recipe ? sanitizeRecipeGender(kit, structuredClone(recipe), target) : null;
    surv.gender = target || normalizeSpriteGender(surv.recipe?.gender) || normalizeSpriteGender(surv.gender);
}

// P0-5：彻底分离立绘视觉特征（spriteAppearance）与剧情/档案展示外貌（narrativeAppearance），
// 不再把程序立绘描述硬拼进 AI 剧情外貌；保留 spriteDesc / rawAppearance / appearance 向后兼容读取。
export function attachFixedSpriteDescription(surv, kitIdOverride = '') {
    if (!surv || !surv.recipe) return surv;
    const kitId = kitIdOverride || surv.recipe.kitId || 'wasteland-v3';
    try {
        const kit = getSpriteKitById(kitId);
        if (!kit) return surv;
        const spriteDesc = describeSpriteRecipe(kit, surv.recipe);
        if (spriteDesc) {
            const prevDesc = String(surv.spriteAppearance || surv.spriteDesc || '').trim();
            const curApp = String(surv.appearance || '').trim();
            let baseNarrative = '';
            if (curApp && curApp !== prevDesc && curApp !== spriteDesc) {
                baseNarrative = prevDesc && curApp.startsWith(`${prevDesc}；`)
                    ? curApp.slice(prevDesc.length + 1).trim()
                    : curApp;
            } else if (surv.narrativeAppearance !== undefined && String(surv.narrativeAppearance).trim()) {
                baseNarrative = String(surv.narrativeAppearance).trim();
            } else if (surv.rawAppearance !== undefined && String(surv.rawAppearance).trim()) {
                baseNarrative = String(surv.rawAppearance).trim();
            }
            surv.spriteAppearance = spriteDesc;
            surv.spriteDesc = spriteDesc;
            surv.narrativeAppearance = baseNarrative;
            surv.rawAppearance = baseNarrative;
            surv.appearance = baseNarrative || spriteDesc;
        }
    } catch { /* ignore */ }
    return surv;
}

export function getSurvivorDisplayAppearance(surv) {
    if (!surv || typeof surv !== 'object') return '';
    return String(surv.narrativeAppearance || surv.rawAppearance || surv.appearance || surv.spriteAppearance || surv.spriteDesc || '').trim();
}

export function getSurvivorSpriteAppearance(surv) {
    if (!surv || typeof surv !== 'object') return '';
    return String(surv.spriteAppearance || surv.spriteDesc || '').trim();
}

export const SURVIVOR_STATUSES = Object.freeze(['unmet', 'wild', 'member', 'hostile', 'dead']);
const ABILITY_KEYS = Object.freeze(['str', 'dex', 'con', 'int', 'wis', 'cha']);

export function isPromptExampleGhostSurvivor(survivorOrFields, identity) {
    return isSurvivalGhostRecord(survivorOrFields, identity);
}

function companionIdentity(state, config, ctx) {
    return {
        leadName: state.survivors?.byId?.lead?.name || state.protagonist?.name,
        tavernUserName: ctx.tavernUserName ?? config?.tavernUserName,
        tavernUserBio: ctx.tavernUserBio ?? config?.tavernUserBio,
    };
}

function isGhostCompanionOp(state, config, op, ctx) {
    const identity = companionIdentity(state, config, ctx);
    const existing = state.survivors?.byId?.[op.survivorId];
    return isSurvivalGhostRecord(op, identity) || isSurvivalGhostRecord(existing, identity);
}

const FAVOR_WORD_DELTAS = Object.freeze({
    大涨: 8,
    大幅上升: 8,
    明显上升: 5,
    上升: 3,
    微涨: 2,
    轻微上升: 2,
    平淡: 0,
    微降: -2,
    轻微下降: -2,
    下降: -4,
    明显下降: -8,
    大降: -8,
    骤降: -8,
    大幅下降: -15,
    暴跌: -25,
    仇视: -40,
});

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function hashSeed(text) {
    let h = 2166136261 >>> 0;
    const str = String(text ?? '');
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function hashSeedAvalanche(text) {
    let h = hashSeed(text);
    // Murmur3 32-bit avalanche finalizer，消除短后缀低位偏斜，保证确定性 1d20 均匀分布
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
}

const RECRUIT_SPEECH_KEYWORD_RE = /交涉|口才|魅力|领袖|谈判|说服|游说|外交|persuasion|charisma|diplomacy|leader/i;
const RECRUIT_HIGH_VALUE_ROLE_RE = /医|药|诊|护|工|技|修|电|械|焊|军|警|兵|特|狙|斥候|猎|指挥|队长|学者|专家|科学家|退伍|退役|哨|铁匠|博士/i;

function collectTextTokens(value, out = []) {
    if (!value) return out;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed) out.push(trimmed);
        return out;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectTextTokens(item, out);
        return out;
    }
    if (typeof value === 'object') {
        for (const key of ['name', 'label', 'title', 'id', 'desc', 'description']) {
            if (typeof value[key] === 'string' && value[key].trim()) {
                out.push(value[key].trim());
            }
        }
    }
    return out;
}

function resolveProtagonistChaScore(state, options = {}) {
    if (Number.isFinite(Number(options.chaScore))) {
        return clamp(Math.round(Number(options.chaScore)), 1, 30);
    }
    if (typeof options.getAbilityScore === 'function') {
        try {
            const v = Number(options.getAbilityScore('lead', 'cha'));
            if (Number.isFinite(v) && v >= 1 && v <= 30) return Math.round(v);
        } catch { /* fall through */ }
    }
    const lead = state?.survivors?.byId?.lead;
    const direct = lead?.abilities?.cha
        ?? lead?.attributes?.cha
        ?? lead?.stats?.cha
        ?? state?.startConfig?.protagonist?.abilities?.cha;
    if (direct !== undefined && direct !== null && direct !== '' && Number.isFinite(Number(direct))) {
        return clamp(Math.round(Number(direct)), 1, 30);
    }
    return 10;
}

function resolveProtagonistSpeechBonus(state, options = {}) {
    if (Number.isFinite(Number(options.speechBonus))) {
        return Math.max(0, Math.round(Number(options.speechBonus)));
    }
    const lead = state?.survivors?.byId?.lead;
    const prot = state?.startConfig?.protagonist;
    const tokens = [];
    collectTextTokens(lead?.specialties, tokens);
    collectTextTokens(lead?.skills, tokens);
    collectTextTokens(lead?.traits, tokens);
    collectTextTokens(lead?.trait, tokens);
    collectTextTokens(lead?.roleTitle, tokens);
    collectTextTokens(prot?.specialties, tokens);
    collectTextTokens(prot?.skills, tokens);
    collectTextTokens(prot?.traits, tokens);
    collectTextTokens(prot?.trait, tokens);
    collectTextTokens(prot?.occupation, tokens);
    return tokens.some((t) => RECRUIT_SPEECH_KEYWORD_RE.test(t)) ? 2 : 0;
}

function resolveRecruitAffinityBonus(affinity) {
    if (affinity >= 65) return 6;
    if (affinity >= 50) return 4;
    if (affinity >= 30) return 2;
    if (affinity >= 15) return 1;
    return 0;
}

function resolveRecruitOfferBonus(options = {}) {
    if (Number.isFinite(Number(options.offerBonus))) {
        return Math.max(0, Math.round(Number(options.offerBonus)));
    }
    const extra = options.extraOffer;
    if (!extra) return 0;
    if (extra === true) return 2;
    if (typeof extra === 'number') {
        if (!Number.isFinite(extra) || extra <= 0) return 0;
        return extra >= 3 ? 3 : 2;
    }
    if (typeof extra === 'string') {
        const trimmed = extra.trim();
        if (!trimmed) return 0;
        return /medicine|meds|药|医/i.test(trimmed) ? 3 : 2;
    }
    if (typeof extra === 'object') {
        let totalQty = 0;
        let hasMedicine = false;
        for (const [rawKey, rawAmt] of Object.entries(extra)) {
            const amt = Number(rawAmt) || 0;
            if (amt <= 0) continue;
            totalQty += amt;
            if (/medicine|meds|药|医/i.test(rawKey)) hasMedicine = true;
        }
        if (totalQty <= 0) return 0;
        return (hasMedicine || totalQty >= 3) ? 3 : 2;
    }
    return 0;
}

function resolveRecruitCandidateDc(candidate, options = {}) {
    if (Number.isFinite(Number(options.dc))) {
        return Math.max(1, Math.round(Number(options.dc)));
    }
    if (Number.isFinite(Number(candidate?.recruitDc))) {
        return Math.max(1, Math.round(Number(candidate.recruitDc)));
    }
    const roleText = [
        candidate?.roleTitle,
        candidate?.occupation,
        candidate?.className,
        candidate?.bio,
    ].filter(Boolean).join(' ');
    return RECRUIT_HIGH_VALUE_ROLE_RE.test(roleText) ? 13 : 11;
}

function formatSignedMod(n) {
    return n >= 0 ? `+${n}` : `${n}`;
}

function buildRecruitFailAdvice({ roll, total, dc, affinity, offerBonus, morale }) {
    const hints = [];
    if (affinity < 30) {
        hints.push(`先互动提升好感（当前 ${affinity}，达 30/50/65 可获 +2/+4/+6 加值）`);
    } else if (affinity < 65) {
        hints.push(`继续互动拉高好感至 ${affinity < 50 ? '50(+4)' : '65(+6)'}`);
    }
    if (offerBonus <= 0) {
        hints.push('备齐口粮/净水/药品筹码（+2~+3）');
    }
    if (morale < 35) {
        hints.push('先拉升营地士气摆脱士气减值');
    }
    const gapText = roll === 1
        ? '本次交涉意外失言（大失败）'
        : `还差 ${Math.max(1, dc - total)} 点说服力`;
    const actionText = hints.length ? hints.join('或') : '提升主角魅力/口才或择日再试';
    return `对方仍心存戒备（${gapText}），可${actionText}后再来游说。`;
}

// 统一废土招募魅力/口才检定（纯函数、确定性可重放，绝不使用无种子 Math.random）
export function evaluateRecruitPersuasionCheck(state, candidate, options = {}) {
    const day = Number(options.day ?? state?.clock?.day ?? state?.day) || 1;
    const attempt = Number.isFinite(Number(options.attempt))
        ? Math.max(0, Math.round(Number(options.attempt)))
        : Math.max(0, Number(candidate?.recruitAttempts) || 0);
    const candKey = String(candidate?.id || candidate?.name || 'npc').trim() || 'npc';
    const seed = String(
        options.seed
        || `${state?.startConfig?.seed || 'default'}|recruit-persuasion|d${day}|${candKey}|att${attempt}`,
    );

    const roll = Number.isFinite(Number(options.rollOverride))
        ? clamp(Math.round(Number(options.rollOverride)), 1, 20)
        : (hashSeedAvalanche(seed) % 20) + 1;

    const chaScore = resolveProtagonistChaScore(state, options);
    const chaMod = Math.floor((chaScore - 10) / 2);
    const speechBonus = resolveProtagonistSpeechBonus(state, options);

    const affinity = Number.isFinite(Number(options.affinity))
        ? Number(options.affinity)
        : (Number(candidate?.dims?.好感 ?? candidate?.affinity ?? candidate?.favor ?? 0) || 0);
    const affinityBonus = resolveRecruitAffinityBonus(affinity);

    const offerBonus = resolveRecruitOfferBonus(options);

    const morale = readMorale(options.morale ?? state?.camp?.morale);
    const moraleBonus = morale >= 70 ? 1 : (morale < 35 ? -1 : 0);

    const dc = resolveRecruitCandidateDc(candidate, options);
    const total = roll + chaMod + speechBonus + affinityBonus + offerBonus + moraleBonus;
    const critSuccess = roll === 20;
    const critFail = roll === 1;
    const ok = critSuccess || (!critFail && total >= dc);
    const margin = total - dc;

    const parts = [`1d20(${roll})`, `魅力(${formatSignedMod(chaMod)})`];
    if (speechBonus !== 0) parts.push(`口才(${formatSignedMod(speechBonus)})`);
    if (affinityBonus !== 0) parts.push(`好感(${formatSignedMod(affinityBonus)})`);
    if (offerBonus !== 0) parts.push(`筹码(${formatSignedMod(offerBonus)})`);
    if (moraleBonus !== 0) parts.push(`士气(${formatSignedMod(moraleBonus)})`);
    const critTag = critSuccess ? ' [大成功]' : (critFail ? ' [大失败]' : '');
    const breakdown = `${parts.join(' + ')} = ${total} vs DC ${dc}${critTag}`;
    const failAdvice = ok ? '' : buildRecruitFailAdvice({ roll, total, dc, affinity, offerBonus, morale });

    return {
        ok,
        roll,
        chaScore,
        chaMod,
        speechBonus,
        affinityBonus,
        offerBonus,
        moraleBonus,
        total,
        dc,
        margin,
        affinity,
        morale,
        critSuccess,
        critFail,
        seed,
        breakdown,
        failAdvice,
    };
}

// 确定性生成幸存者默认六维（8..15），若外部 stats 系统已有档案则优先以外部为准
export function deriveDefaultAbilities(survivorId, seed = 'default') {
    const out = {};
    for (const key of ABILITY_KEYS) {
        const h = hashSeed(`${seed}|${survivorId}|${key}`);
        out[key] = 8 + (h % 8); // 8..15
    }
    return out;
}

export function createInitialSurvivorsState() {
    return {
        byId: {},
        ops: [],
        favorEvents: [],
    };
}

function getGrudgeThreshold(config) {
    const t = Number(config?.rules?.grudgeThreshold);
    return Number.isFinite(t) ? t : -30;
}

function getRecruitRequirements(config) {
    const req = config?.rules?.recruitRequirements || {};
    return {
        minFavor: Number.isFinite(Number(req.minFavor)) ? Number(req.minFavor) : 20,
        minMorale: Number.isFinite(Number(req.minMorale)) ? Number(req.minMorale) : 30,
        requireBed: req.requireBed !== false,
    };
}

// 名额和士气在展示、点击与重放时使用同一门禁。旧正文仅由新提交入口显式接入。
export function recruitCampGate(camp, config, members = Number(camp?.memberCount) || 1) {
    const req = getRecruitRequirements(config);
    const morale = readMorale(camp?.morale, 0);
    if (morale < req.minMorale) {
        return { ok: false, reason: 'recruit-morale-too-low', short: '士气不足',
            message: `营地士气不足（当前 ${morale}，招募需要 >= ${req.minMorale}）` };
    }
    const beds = Number(camp?.beds) || 0;
    if (req.requireBed && members >= beds) {
        return { ok: false, reason: 'recruit-no-beds', short: '床位已满',
            message: `营地床位已满（${members}/${beds}），请先建造庇护所` };
    }
    return { ok: true };
}

// 仅敌对来源的事件访客在首次入营时有 5% 概率潜伏。结果随入营指令保存，重放不抽取。
const EVENT_MOLE_CHANCE = 0.05;
export function visitorRecruitOp(survivor, eventInvite = false) {
    const op = { v: 1, op: 'recruit', survivorId: survivor.id, eventCheck: survivor.eventCheck, eventInvite };
    if (survivor.hostileSource) {
        op.isMole = survivor.isMole ?? (createSeededRng(`${survivor.id}|mole`).next() < EVENT_MOLE_CHANCE);
    }
    return op;
}

function releaseCampPosts(camp, survivorId) {
    if (!camp || !camp.assignments) return;
    if (Object.prototype.hasOwnProperty.call(camp.assignments, survivorId)) {
        delete camp.assignments[survivorId];
    }
}

function syncCampMemberCount(state, delta = 0) {
    if (!state?.camp) return;
    const base = Number.isInteger(state.camp.memberCount) ? state.camp.memberCount : 1;
    state.camp.memberCount = Math.max(1, base + delta);
}

function checkGrudgeTransition(state, surv, config, reason = 'grudge-threshold') {
    if (!surv || surv.status === 'dead' || surv.status === 'hostile') return false;
    const threshold = getGrudgeThreshold(config);
    if (surv.dims.好感 <= threshold) {
        const wasMember = surv.status === 'member';
        surv.status = 'hostile';
        surv.grudge = true;
        surv.grudgeReason = reason;
        if (wasMember) {
            releaseCampPosts(state.camp, surv.id);
            syncCampMemberCount(state, -1);
        }
        return true;
    }
    return false;
}

export function ensureSurvivorRecord(state, survivorId, defaults = {}) {
    if (!state.survivors) state.survivors = createInitialSurvivorsState();
    const id = String(survivorId || '').trim();
    if (!id) return null;
    if (!state.survivors.byId[id]) {
        const seed = state.startConfig?.seed || 'default';
        state.survivors.byId[id] = {
            id,
            name: String(defaults.name || id),
            status: defaults.status || 'unmet',
            gender: null,
            recipe: null,
            abilities: defaults.abilities ? { ...defaults.abilities } : deriveDefaultAbilities(id, seed),
            dims: {
                好感: Number(defaults.favor) || 0,
                信任: Number(defaults.trust) || 0,
                愧疚: 0,
            },
            daily: { day: state.clock?.day || 1, gained: {}, dropped: 0 },
            wounds: [],
            injury: 0,
            stamina: Number.isFinite(Number(defaults.stamina)) ? Number(defaults.stamina) : 100,
            energy: Number.isFinite(Number(defaults.energy)) ? Number(defaults.energy) : 100,
            exhaustionDays: 0,
            grudge: false,
            grudgeReason: '',
            metTurnId: null,
            recruitedDay: null,
            expelledCount: 0,
            roleTitle: String(defaults.roleTitle || '废土幸存者'),
        };
        setSurvivorSprite(state.survivors.byId[id], defaults.recipe, defaults.gender);
    }
    const surv = state.survivors.byId[id];
    surv.gender = normalizeSpriteGender(surv.gender) || normalizeSpriteGender(surv.recipe?.gender);
    ensureSurvivorVitals(surv);
    return surv;
}

// 1. survivor-meet: unmet -> wild（若已存在且活着则刷新名/配方；dead 拒收）
export function applySurvivorMeet(state, config, op, ctx = {}) {
    const id = String(op?.survivorId || '').trim();
    if (!id) return { ok: false, reason: 'invalid-survivor-id', message: '缺少 survivorId' };
    if (id !== 'lead' && isGhostCompanionOp(state, config, op, ctx)) {
        return { ok: false, reason: 'prompt-example-ghost', message: `忽略世界书示例脏同伴：${String(op?.name || id)}` };
    }
    const existing = state.survivors?.byId?.[id];
    if (op.eventCheck) {
        if (state.eventChecks?.[op.eventCheck]?.passed !== true) return { ok: false, reason: 'missing-event-success' };
        if (existing) return { ok: true, duplicate: true, survivor: existing };
    }
    if (existing && existing.status === 'dead') {
        return { ok: false, reason: 'survivor-dead', message: `幸存者 ${existing.name} 已死亡，无法再次遇见` };
    }
    const surv = ensureSurvivorRecord(state, id, {
        name: op.name,
        status: 'unmet',
    });
    if (op.name) surv.name = String(op.name);
    const gender = normalizeSpriteGender(op.gender) || normalizeSpriteGender(op.recipe?.gender) || surv.gender;
    if (op.recipe || gender) {
        setSurvivorSprite(surv, op.recipe || surv.recipe, gender);
        attachFixedSpriteDescription(surv);
    }
    if (surv.status === 'unmet') {
        surv.status = 'wild';
        surv.metTurnId = ctx.turnId || null;
        if (hasCornerstone(state, 'cs_wasteland_repute')) {
            surv.dims.好感 = clamp((Number(surv.dims?.好感) || 0) + 12, -100, 100);
        }
    }
    if (op.eventCheck) {
        surv.eventCheck = op.eventCheck;
        surv.dims.好感 = getRecruitRequirements(config).minFavor;
        surv.bio = op.description;
        surv.narrativeAppearance = op.description;
        if (op.hostileSource) surv.hostileSource = op.hostileSource;
        surv.recipe = deriveCompanionRecipeFromText({ name: surv.name, gender, appearance: op.description,
            seed: `${state.startConfig?.seed || 'default'}|${id}`, kitId: config?.spriteKit?.id || 'wasteland-v3' });
        attachFixedSpriteDescription(surv);
    }
    state.survivors.ops.push({ ...op, ...(surv.gender ? { gender: surv.gender } : {}), recipe: surv.recipe, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, survivor: surv };
}

// 2. recruit: wild -> member，校验好感 / 士气 / 床位，并强制执行魅力/口才检定（废除无条件一拉即入队）
export function applySurvivorRecruit(state, config, op, ctx = {}) {
    if (op === undefined && config && typeof config === 'object' && ('survivorId' in config || config.op === 'recruit')) {
        op = config;
        config = null;
    }
    const id = String(op?.survivorId || '').trim();
    if (!id) {
        return { ok: false, reason: 'invalid-survivor-id', message: '缺少 survivorId' };
    }
    if (id !== 'lead' && isGhostCompanionOp(state, config, op, ctx)) {
        return { ok: false, reason: 'prompt-example-ghost', message: `忽略世界书示例脏同伴：${String(op?.name || id)}` };
    }
    let surv = state.survivors?.byId?.[id] || null;
    if (!surv && op?.name) {
        surv = ensureSurvivorRecord(state, id, {
            name: op.name,
            status: 'wild',
            roleTitle: op.roleTitle,
            recipe: op.recipe,
            favor: Number(op.favor) || 0,
            trust: Number(op.trust) || 0,
        });
        surv.status = 'wild';
        surv.metTurnId = ctx.turnId || null;
    }
    if (!surv) {
        return { ok: false, reason: 'survivor-not-found', message: `未遇见幸存者：${id}` };
    }
    if (surv.status === 'dead') {
        return { ok: false, reason: 'survivor-dead', message: `${surv.name} 已死亡，无法招募` };
    }
    if (surv.status === 'member') {
        return { ok: false, reason: 'already-member', message: `${surv.name} 已是营地成员` };
    }
    if (surv.status === 'hostile') {
        return { ok: false, reason: 'survivor-hostile', message: `${surv.name} 与营地敌对，无法招募` };
    }
    if (surv.status === 'unmet' && (op?.name || op?.allowUnmet)) {
        surv.status = 'wild';
    }
    if (surv.status !== 'wild') {
        return { ok: false, reason: 'recruit-not-wild', message: `${surv.name} 当前状态（${surv.status}）不可招募` };
    }

    const req = getRecruitRequirements(config);
    const effectiveMinFavor = hasCornerstone(state, 'cs_wasteland_repute')
        ? Math.max(0, req.minFavor - 5)
        : req.minFavor;
    const favor = Number(surv.dims?.好感) || 0;
    if (surv.eventCheck || op.eventCheck) {
        if (!surv.eventCheck || op.eventCheck !== surv.eventCheck || state.eventChecks?.[op.eventCheck]?.passed !== true
            || Boolean(surv.hostileSource) !== (typeof op.isMole === 'boolean')) return { ok: false, reason: 'invalid-event-visitor' };
    }
    const invited = Boolean(surv.eventCheck && op.eventInvite && !surv.recruitedDay);
    if (!invited && favor < effectiveMinFavor) {
        return {
            ok: false,
            reason: 'recruit-favor-too-low',
            survivor: surv,
            failAdvice: `当前好感 ${favor}，需先互动提升至 >= ${effectiveMinFavor} 才能正式游说招募。`,
            message: `${surv.name} 好感不足（当前 ${favor}，需要 >= ${effectiveMinFavor}）`,
        };
    }

    const gate = recruitCampGate(state.camp, config);
    if (!gate.ok) return { ...gate, survivor: surv };

    // 若携带额外招募物资筹码对象且营地库存包含对应资源，先校验库存充足（仅交涉通过正式入队时扣除）
    const pendingOfferCosts = [];
    if (op?.extraOffer && typeof op.extraOffer === 'object' && !Array.isArray(op.extraOffer) && state.camp?.resources) {
        const resDefs = new Map((config?.resources || []).map((r) => [r.id, r]));
        for (const [rawKey, rawQty] of Object.entries(op.extraOffer)) {
            const qty = Number(rawQty) || 0;
            if (qty <= 0) continue;
            const resKey = (rawKey === 'medicine' || rawKey === 'meds')
                ? resolveCampResourceId(state.camp, config, ['medicine', 'meds'], '药品')
                : rawKey;
            if (!Object.prototype.hasOwnProperty.call(state.camp.resources, resKey)) continue;
            const have = Number(state.camp.resources[resKey]) || 0;
            if (have + 1e-9 < qty) {
                return {
                    ok: false,
                    reason: 'insufficient-resources',
                    survivor: surv,
                    missing: resKey,
                    message: `${resDefs.get(resKey)?.name || resKey}不足（筹码需要 ${qty}，当前 ${Math.floor(have)}）`,
                };
            }
            pendingOfferCosts.push({ resKey, qty });
        }
    }

    const currentDay = Number(state.clock?.day) || 1;
    let persuasionCheck = null;
    if (!invited && op?.bypassPersuasion !== true) {
        persuasionCheck = evaluateRecruitPersuasionCheck(state, surv, {
            extraOffer: op?.extraOffer,
            offerBonus: op?.offerBonus,
            dc: op?.dc,
            seed: op?.persuasionSeed || op?.seed,
            rollOverride: op?.rollOverride,
            day: currentDay,
            attempt: surv.recruitAttempts || 0,
            getAbilityScore: ctx?.getAbilityScore || null,
        });
        surv.lastPersuasionCheck = persuasionCheck;
        surv.recruitAttempts = (Number(surv.recruitAttempts) || 0) + 1;

        if (!persuasionCheck.ok) {
            // 检定未通过：绝不删除 NPC，保留在野访客身份，好感微涨 +2（已搭上线）
            surv.status = 'wild';
            if (!surv.dims || typeof surv.dims !== 'object') surv.dims = { 好感: 0, 信任: 0, 愧疚: 0 };
            surv.dims.好感 = clamp((Number(surv.dims.好感) || 0) + 2, -100, 100);
            const failMsg = `【口才交涉未通过】${surv.name}暂未答应入队（${persuasionCheck.breakdown}）。${persuasionCheck.failAdvice}`;
            if (state.camp) {
                state.camp.lastSkillCheckOutcome = {
                    kind: 'recruit-persuasion',
                    day: currentDay,
                    survivorId: surv.id,
                    survivorName: surv.name,
                    passed: false,
                    stat: 'cha',
                    statLabel: '魅力/口才',
                    outcomeBadge: persuasionCheck.critFail ? '口才交涉大失手' : '口才交涉未过',
                    breakdown: persuasionCheck.breakdown,
                    failAdvice: persuasionCheck.failAdvice,
                    persuasionCheck,
                    message: failMsg,
                };
            }
            if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`[招募游说未果] ${surv.name}（${persuasionCheck.breakdown}）— 保留在野访客，好感 +2`);
            state.survivors.ops.push({
                ...op,
                turnId: ctx.turnId,
                ordinal: ctx.ordinal,
                outcome: 'persuasion-failed',
                persuasionCheck,
            });
            return {
                ok: false,
                reason: 'recruit-persuasion-failed',
                survivor: surv,
                persuasionCheck,
                failAdvice: persuasionCheck.failAdvice,
                message: failMsg,
            };
        }
    }

    // 交涉通过后兑现额外招募物资筹码
    if (pendingOfferCosts.length && state.camp?.resources && op?.consumeOffer !== false) {
        for (const { resKey, qty } of pendingOfferCosts) {
            const have = Number(state.camp.resources[resKey]) || 0;
            state.camp.resources[resKey] = Math.max(0, Math.round((have - qty) * 100) / 100);
        }
    }

    surv.status = 'member';
    surv.recruitedDay = currentDay;
    if (surv.hostileSource) surv.isMole ??= op.isMole;
    assignPersonalQuest(surv, state.startConfig?.seed || 'default');
    syncCampMemberCount(state, 1);

    const successMsg = persuasionCheck
        ? `【口才交涉成功】${surv.name}正式加入营地（${persuasionCheck.breakdown}）`
        : `${surv.name}正式加入营地`;
    if (persuasionCheck) {
        if (state.camp) {
            state.camp.lastSkillCheckOutcome = {
                kind: 'recruit-persuasion',
                day: currentDay,
                survivorId: surv.id,
                survivorName: surv.name,
                passed: true,
                stat: 'cha',
                statLabel: '魅力/口才',
                outcomeBadge: persuasionCheck.critSuccess ? '口才大成' : '口才交涉成功',
                breakdown: persuasionCheck.breakdown,
                failAdvice: '',
                persuasionCheck,
                message: successMsg,
            };
        }
        if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
        state.pendingBriefLines.push(`[招募成功] ${successMsg}`);
        appendChronicleEntry(state, {
            id: `chr_recruit_${surv.id}_d${currentDay}_att${surv.recruitAttempts || 1}`,
            kind: 'interaction',
            day: currentDay,
            title: `第${currentDay}天·游说招揽「${surv.name}」入队`,
            overview: `凭借魅力与口才打动了${surv.name}，对方正式加入营地。`,
            details: `${successMsg}。`,
            impact: `新成员入队（${persuasionCheck.breakdown}）`,
            summary: `【第${currentDay}天｜口才交涉成功】${surv.name}正式加入营地（${persuasionCheck.breakdown}）。`,
            participants: [state.survivors?.byId?.lead?.name || '营长', surv.name || surv.id],
            location: state.camp?.name || '据点',
            outcome: 'recruited',
            tags: ['招募', '口才交涉'],
            source: 'survival',
        });
    }

    state.survivors.ops.push({
        ...op,
        turnId: ctx.turnId,
        ordinal: ctx.ordinal,
        ...(persuasionCheck ? { persuasionCheck } : {}),
    });
    return {
        ok: true,
        survivor: surv,
        persuasionCheck,
        message: successMsg,
    };
}

// 3. expel: member -> wild（若好感跌破结仇阈值则转 hostile），扣好感并释放全部岗位
export function applySurvivorExpel(state, config, op, ctx = {}) {
    const id = String(op?.survivorId || '').trim();
    const surv = state.survivors?.byId?.[id];
    if (!surv) {
        return { ok: false, reason: 'survivor-not-found', message: `幸存者不存在：${id}` };
    }
    if (surv.status !== 'member') {
        return { ok: false, reason: 'expel-not-member', message: `${surv.name} 不是营地成员，无法驱逐` };
    }

    releaseCampPosts(state.camp, id);
    syncCampMemberCount(state, -1);
    surv.expelledCount = (surv.expelledCount || 0) + 1;

    // 驱逐直接大幅打击好感与信任
    const favorBefore = surv.dims.好感;
    surv.dims.好感 = clamp(favorBefore - 35, -100, 100);
    surv.dims.信任 = clamp((surv.dims.信任 || 0) - 25, -100, 100);
    surv.status = 'wild';

    const becameHostile = checkGrudgeTransition(state, surv, config, 'expelled-grudge');
    appendChronicleEntry(state, {
        kind: 'event',
        day: state.clock?.day || 1,
        title: `逐出营地：${surv.name}`,
        overview: `${surv.name}被逐出「${state.camp?.name || '避难所'}」，彼此关系降至冰点。`,
        details: becameHostile ? `${surv.name}怀恨离去并转为敌对。` : `${surv.name}收拾行囊离开据点，流落荒原。`,
        impact: becameHostile ? '关系破裂·结仇' : '成员离队',
        summary: `【第${state.clock?.day || 1}天｜驱逐】将${surv.name}逐出营地${becameHostile ? '（已结仇）' : ''}。`,
        participants: [state.survivors?.byId?.lead?.name || '营长', surv.name || surv.id],
        tags: ['驱逐', '离队'],
        source: 'survival',
    });
    state.survivors.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal, becameHostile });
    return { ok: true, survivor: surv, favorBefore, favorAfter: surv.dims.好感, becameHostile };
}

// 4. attack: wild / member / hostile -> hostile（强制结仇、释放岗位；dead 拒收）
export function applySurvivorAttack(state, config, op, ctx = {}) {
    const id = String(op?.survivorId || '').trim();
    const surv = state.survivors?.byId?.[id];
    if (!surv) {
        return { ok: false, reason: 'survivor-not-found', message: `目标幸存者不存在：${id}` };
    }
    if (surv.status === 'dead') {
        return { ok: false, reason: 'survivor-dead', message: `${surv.name} 已死亡` };
    }
    if (surv.status === 'unmet') {
        return { ok: false, reason: 'survivor-unmet', message: `尚未遇见 ${surv.name}` };
    }

    const wasMember = surv.status === 'member';
    if (wasMember) {
        releaseCampPosts(state.camp, id);
        syncCampMemberCount(state, -1);
    }

    const threshold = getGrudgeThreshold(config);
    surv.dims.好感 = clamp(Math.min(surv.dims.好感 - 50, threshold - 10), -100, 100);
    surv.dims.信任 = clamp((surv.dims.信任 || 0) - 40, -100, 100);
    surv.status = 'hostile';
    surv.grudge = true;
    surv.grudgeReason = 'attacked';
    appendChronicleEntry(state, {
        kind: 'event',
        day: state.clock?.day || 1,
        title: `与${surv.name}彻底决裂`,
        overview: `营地与${surv.name}爆发武力冲突，对方已转为死敌。`,
        details: `${surv.name}在冲突中负伤脱身，此后将视避难所为仇敌。`,
        impact: '彻底结仇',
        summary: `【第${state.clock?.day || 1}天｜冲突】与${surv.name}动武并彻底结仇。`,
        participants: [state.survivors?.byId?.lead?.name || '营长', surv.name || surv.id],
        tags: ['冲突', '敌对'],
        source: 'survival',
    });
    state.survivors.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, survivor: surv };
}

// 5. 阵亡与伤势回写（供 s15 战斗战报与跨日伤病调用）
export function applySurvivorWounds(state, survivorId, wounds = [], { dead = false } = {}) {
    const surv = state.survivors?.byId?.[survivorId];
    if (!surv) return { ok: false, reason: 'survivor-not-found' };
    for (const w of Array.isArray(wounds) ? wounds : []) {
        if (w) surv.wounds.push(typeof w === 'string' ? { label: w, severity: 'minor' } : { ...w });
    }
    if (dead && surv.status !== 'dead') {
        const wasMember = surv.status === 'member';
        surv.status = 'dead';
        if (wasMember) {
            releaseCampPosts(state.camp, survivorId);
            syncCampMemberCount(state, -1);
        }
    }
    return { ok: true, survivor: surv };
}

// 6. recipe-edit: 更新幸存者拼装立绘配方
export function applySurvivorRecipeEdit(state, op, ctx = {}) {
    const id = String(op?.survivorId || '').trim();
    const surv = state.survivors?.byId?.[id];
    if (!surv) return { ok: false, reason: 'survivor-not-found', message: `幸存者不存在：${id}` };
    setSurvivorSprite(surv, op.recipe, op.recipe?.gender);
    if (id === 'lead' && state.protagonist) {
        state.protagonist.gender = surv.gender;
        state.protagonist.recipe = structuredClone(surv.recipe);
    }
    attachFixedSpriteDescription(surv);
    state.survivors.ops.push({ ...op, recipe: surv.recipe, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, survivor: surv };
}

export const BOND_MILESTONES = Object.freeze([30, 60, 90]);

export function getNextBondMilestone(surv) {
    if (!surv || surv.id === 'lead' || surv.status === 'dead' || surv.status === 'hostile') return null;
    const favor = Number(surv.dims?.好感) || 0;
    const claimed = Array.isArray(surv.claimedBondMilestones) ? surv.claimedBondMilestones : [];
    for (const m of BOND_MILESTONES) {
        if (favor >= m && !claimed.includes(m)) return m;
    }
    return null;
}

const ABILITY_LABEL_MAP = Object.freeze({
    str: '力量',
    dex: '敏捷',
    con: '体质',
    int: '智力',
    wis: '感知',
    cha: '魅力',
});

// 6b. survivor-action: 成员营地实务多选项互动（包扎疗伤 / 额外配给 / 联合特训 / 战前动员 / 羁绊里程碑）
export function applySurvivorAction(state, config, op, ctx = {}) {
    const id = String(op?.survivorId || '').trim();
    const action = String(op?.action || '').trim();
    const surv = state.survivors?.byId?.[id];
    if (action === 'chat-favor' && op.trustDelta !== undefined) {
        if (id === 'lead' || surv?.status !== 'member' || activeSquadIds(state).has(id)) {
            return { ok: false, reason: 'invalid-chat-member', message: '只能与在营同伴建立信任。' };
        }
        if (!Number.isInteger(op.trustDelta) || Math.abs(op.trustDelta) > 20) return { ok: false, reason: 'invalid-trust-delta' };
    }
    if (!surv) return { ok: false, reason: 'survivor-not-found', message: `幸存者不存在：${id}` };
    if (surv.status === 'dead') return { ok: false, reason: 'survivor-dead', message: `${surv.name} 已死亡` };
    if (surv.status === 'hostile') return { ok: false, reason: 'survivor-hostile', message: `${surv.name} 当前处于敌对状态` };
    if (state.camp?.injuryCare && action === 'treat') {
        return { ok: false, reason: 'medical-work-required', message: '请到医疗设施清创包扎。' };
    }

    const currentDay = Number(state.clock?.day) || 1;
    if (!surv.actionLog || typeof surv.actionLog !== 'object') surv.actionLog = {};
    if (!Array.isArray(surv.claimedBondMilestones)) surv.claimedBondMilestones = [];
    if (!surv.dims || typeof surv.dims !== 'object') surv.dims = { 好感: 0, 信任: 0 };
    if (!surv.abilities || typeof surv.abilities !== 'object') {
        surv.abilities = deriveDefaultAbilities(surv.id, state.startConfig?.seed || 'default');
    }
    const camp = state.camp;
    const resources = camp?.resources || {};
    const resDefs = new Map((config?.resources || []).map((r) => [r.id, r]));

    const spendResource = (resId, qty = 1) => {
        const have = Number(resources[resId]) || 0;
        if (have < qty) return { ok: false, have, need: qty, resName: resDefs.get(resId)?.name || resId };
        resources[resId] = Math.round((have - qty) * 100) / 100;
        return { ok: true, resId, resName: resDefs.get(resId)?.name || resId, left: resources[resId] };
    };

    const addFavor = (delta) => {
        surv.dims.好感 = clamp((Number(surv.dims.好感) || 0) + delta, -100, 100);
        surv.dims.信任 = clamp((Number(surv.dims.信任) || 0) + Math.max(1, Math.round(delta * 0.6)), -100, 100);
    };
    const addMorale = (delta) => {
        if (!camp) return;
        camp.morale = clamp(Math.round(readMorale(camp.morale) + delta), 0, 100);
    };

    let summary = '';
    if (action === 'treat') {
        const hasWounds = (Array.isArray(surv.wounds) && surv.wounds.length > 0) || (Number(surv.injury) || 0) > 0;
        if (!hasWounds) return { ok: false, reason: 'no-wound-to-treat', message: `${surv.name} 当前无伤势` };
        const medId = op.resource || resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品');
        const spent = spendResource(medId, Math.max(1, Number(op.amount) || 1));
        if (!spent.ok) return { ok: false, reason: 'insufficient-resources', message: `${spent.resName}不足，无法包扎疗伤` };
        let curedLabel = '外伤';
        if (Array.isArray(surv.wounds) && surv.wounds.length > 0) {
            const removed = surv.wounds.shift();
            curedLabel = typeof removed === 'string' ? removed : (removed?.label || '战伤');
        }
        if ((Number(surv.injury) || 0) > 0) {
            surv.injury = Math.max(0, Number(surv.injury) - 30);
        }
        const isSelfTreat = surv.id === 'lead';
        if (!isSelfTreat) addFavor(4);
        addMorale(3);
        surv.actionLog.treatDay = currentDay;
        const treatEffectText = isSelfTreat ? '士气+3' : '好感+4、士气+3';
        summary = `消耗 ${spent.resName}×1 为 ${surv.name} 清创包扎，治愈「${curedLabel}」（${treatEffectText}）`;
        appendChronicleEntry(state, {
            id: `chr_act_treat_${surv.id}_d${currentDay}_${ctx.ordinal || 0}`,
            kind: 'interaction',
            day: currentDay,
            title: isSelfTreat ? `第${currentDay}天·${surv.name}自行包扎伤势` : `第${currentDay}天·照料${surv.name}伤势`,
            overview: isSelfTreat
                ? `${surv.name}自行取药清创换药，稳住了伤情。`
                : `营长亲自取药为${surv.name}清创换药，稳住了伤情。`,
            details: `消耗 1 份${spent.resName}妥善处理了「${curedLabel}」，${surv.name}状态明显好转。`,
            impact: isSelfTreat
                ? `${spent.resName}-1、治愈${curedLabel}、士气+3`
                : `${spent.resName}-1、治愈${curedLabel}、${surv.name}好感+4、士气+3`,
            participants: [surv.name],
            location: camp?.name || '据点',
            outcome: 'treated',
            tags: ['照料疗伤', '营地实务'],
        });
    } else if (action === 'gift') {
        if (surv.actionLog.giftDay === currentDay) {
            return { ok: false, reason: 'already-gifted-today', message: `今日已给 ${surv.name} 发放过额外配给` };
        }
        const preferred = op.resource ? [op.resource] : ['food', 'water'];
        const chosenId = preferred.find((rid) => (Number(resources[rid]) || 0) >= 1) || preferred[0];
        const spent = spendResource(chosenId, Math.max(1, Number(op.amount) || 1));
        if (!spent.ok) return { ok: false, reason: 'insufficient-resources', message: `${spent.resName}不足，无法发放额外配给` };
        surv.actionLog.giftDay = currentDay;
        surv.motivatedUntilDay = Math.max(Number(surv.motivatedUntilDay) || 0, currentDay + 1);
        addFavor(5);
        addMorale(2);
        summary = `赠予 ${surv.name} ${spent.resName}×1 额外配给（好感+5、士气+2，至第 ${surv.motivatedUntilDay} 天工效 +25%）`;
        appendChronicleEntry(state, {
            id: `chr_act_gift_${surv.id}_d${currentDay}`,
            kind: 'interaction',
            day: currentDay,
            title: `第${currentDay}天·额外配给（${surv.name}）`,
            overview: `给${surv.name}多留了一份${spent.resName}，对方干劲大增。`,
            details: `在物资紧俏时获得营长照拂，${surv.name}情绪振奋，接下来岗位工效提升 25%。`,
            impact: `${spent.resName}-1、${surv.name}好感+5、士气+2、干劲+25%`,
            participants: [surv.name],
            location: camp?.name || '据点',
            outcome: 'gifted',
            tags: ['额外配给', '营地实务'],
        });
    } else if (action === 'spar') {
        if (surv.status !== 'member') {
            return { ok: false, reason: 'spar-requires-member', message: '仅营地成员可参加联合特训' };
        }
        if (surv.actionLog.sparDay === currentDay) {
            return { ok: false, reason: 'already-sparred-today', message: `今日已与 ${surv.name} 完成过联合特训` };
        }
        const trainKeys = ['str', 'con', 'dex', 'wis', 'int'];
        let pickedKey = trainKeys[0];
        let lowest = Infinity;
        for (const k of trainKeys) {
            const v = Number(surv.abilities[k]) || 10;
            if (v < 18 && v < lowest) {
                lowest = v;
                pickedKey = k;
            }
        }
        const beforeVal = Number(surv.abilities[pickedKey]) || 10;
        const afterVal = Math.min(18, beforeVal + 1);
        surv.abilities[pickedKey] = afterVal;
        surv.actionLog.sparDay = currentDay;
        addFavor(3);
        const abLabel = ABILITY_LABEL_MAP[pickedKey] || pickedKey;
        summary = `与 ${surv.name} 完成联合特训，${abLabel} ${beforeVal}→${afterVal}（好感+3）`;
        appendChronicleEntry(state, {
            id: `chr_act_spar_${surv.id}_d${currentDay}`,
            kind: 'interaction',
            day: currentDay,
            title: `第${currentDay}天·与${surv.name}联合特训`,
            overview: `在据点空地与${surv.name}进行了实战配合与体能特训。`,
            details: `针对短板反复演练，${surv.name}的${abLabel}提升至 ${afterVal}，战备默契进一步增强。`,
            impact: `${surv.name} ${abLabel}+1、好感+3`,
            participants: [surv.name],
            location: camp?.name || '据点',
            outcome: 'trained',
            tags: ['联合特训', '营地实务'],
        });
    } else if (action === 'rest') {
        if (surv.actionLog.restDay === currentDay) {
            return { ok: false, reason: 'already-rested-today', message: `今日已安排 ${surv.name} 轮休歇息` };
        }
        surv.actionLog.restDay = currentDay;
        releaseCampPosts(camp, surv.id);
        const hasFood = (Number(camp?.resources?.food) || 0) > 0;
        const hasWater = (Number(camp?.resources?.water) || 0) > 0;
        const hasBed = (Number(camp?.memberCount) || 1) <= (Number(camp?.beds) || 0);
        const sGain = Math.round((hasBed ? 28 : 16) * (hasFood && hasWater ? 1 : 0.55));
        const eGain = Math.round((hasBed ? 26 : 14) * (hasFood && hasWater ? 1 : 0.55));
        const resV = adjustSurvivorVitals(surv, { staminaDelta: sGain, energyDelta: eGain });
        if (!camp?.injuryCare && (Number(surv.injury) || 0) > 0 && hasFood && hasWater) {
            surv.injury = Math.max(0, Number(surv.injury) - 6);
        }
        addFavor(2);
        summary = `已撤下岗位安排 ${surv.name} 歇息回神（体力 +${resV.staminaDelta}、精力 +${resV.energyDelta}${hasBed ? '' : '，缺床位恢复减半'}）`;
    } else if (action === 'inspire') {
        if (surv.actionLog.inspireDay === currentDay) {
            return { ok: false, reason: 'already-inspired-today', message: `今日已对 ${surv.name} 进行过战前动员` };
        }
        surv.actionLog.inspireDay = currentDay;
        addFavor(3);
        addMorale(4);
        adjustSurvivorVitals(surv, { energyDelta: 8 });
        summary = `与 ${surv.name} 复盘防线部署并鼓舞士气（好感+3、士气+4、精力+8）`;
    } else if (action === 'chat-favor') {
        const delta = Math.max(-20, Math.min(20, Math.round(Number(op.delta) || 0)));
        // 旧草稿没有 trustDelta，保留原本随好感联动的取整（包括负数）；显式 0 表示不联动。
        const trustDelta = op.trustDelta ?? (delta > 0 ? Math.max(1, Math.round(delta / 2))
            : delta < 0 ? Math.min(-1, Math.round(delta / 2)) : 0);
        if (delta) surv.dims.好感 = clamp((Number(surv.dims.好感) || 0) + delta, -100, 100);
        if (trustDelta) surv.dims.信任 = clamp((Number(surv.dims.信任) || 0) + trustDelta, -100, 100);
        const changes = [delta && `好感${delta > 0 ? '+' : ''}${delta}`, trustDelta && `信任${trustDelta > 0 ? '+' : ''}${trustDelta}`];
        summary = `${surv.name} 在交谈中情绪波动（${changes.filter(Boolean).join('、') || '无变化'}）`;
    } else if (action === 'bond-milestone') {
        const milestone = Number(op.milestone) || getNextBondMilestone(surv);
        if (!milestone || !BOND_MILESTONES.includes(milestone)) {
            return { ok: false, reason: 'no-bond-milestone', message: '尚未达到新的羁绊事件门槛' };
        }
        if (surv.claimedBondMilestones.includes(milestone)) {
            return { ok: false, reason: 'bond-already-claimed', message: `信任 ${milestone} 羁绊事件已完成` };
        }
        surv.claimedBondMilestones.push(milestone);
        addMorale(5);
        adjustSurvivorVitals(surv, { energyDelta: 12 });
        const boostKey = milestone >= 90 ? 'cha' : (milestone >= 60 ? 'wis' : 'con');
        surv.abilities[boostKey] = Math.min(18, (Number(surv.abilities[boostKey]) || 10) + 1);
        appendChronicleEntry(state, {
            kind: 'interaction',
            day: currentDay,
            title: `羁绊升华：${surv.name}（信任 ${milestone}）`,
            overview: `与${surv.name}的信任迈上新台阶，彼此成为可靠托付。`,
            details: `${surv.name}在长谈后彻底敞开心扉，能力精进（${ABILITY_LABEL_MAP[boostKey]}+1）。`,
            impact: `士气+5 · ${ABILITY_LABEL_MAP[boostKey]}+1`,
            summary: `【第${currentDay}天｜羁绊】与${surv.name}达成信任 ${milestone} 里程碑。`,
            participants: ['lead', surv.id],
            tags: ['羁绊', '信任里程碑'],
            source: 'survival',
        });
        summary = `解锁 ${surv.name} 信任 ${milestone} 羁绊事件（士气+5、${ABILITY_LABEL_MAP[boostKey]}+1）`;
    } else if (action === 'probe-clue') {
        if (surv.id === 'lead') {
            return { ok: false, reason: 'cannot-probe-self', message: '无法对自己打探线索' };
        }
        if (surv.actionLog.probeClueDay === currentDay) {
            return { ok: false, reason: 'already-probed-today', message: `今日已向 ${surv.name} 试探过异动` };
        }
        const activeThreat = state.threat?.active;
        if (!activeThreat || activeThreat.status === 'resolved' || activeThreat.intelLevel >= activeThreat.maxIntel) {
            return { ok: false, reason: 'no-active-threat-clue', message: '眼下并无待查明的未知危机' };
        }
        surv.actionLog.probeClueDay = currentDay;
        const favor = Number(surv.dims?.好感) || 0;
        const trustBonus = favor >= 50 ? 3 : (favor >= 25 ? 2 : (favor >= 10 ? 1 : 0));
        const role = String(surv.roleTitle || '');
        const checkStat = /医|工|修|技|电/.test(role) ? 'wis' : 'cha';
        const score = resolveProtagonistStatScore(state, checkStat, ctx?.getAbilityScore || null);
        const checkRes = runCampSkillCheck({
            stat: checkStat,
            dc: 12,
            score,
            bonus: trustBonus,
            seed: `${ctx?.sessionId || state.startConfig?.seed || 'default'}|probe|${currentDay}|${surv.id}|${activeThreat.id}`,
        });
        let clueUnlocked = false;
        let clueText = '';
        if (checkRes.passed) {
            const bankItem = activeThreat.clueBank?.[activeThreat.intelLevel];
            const witnessText = String(bankItem?.text || `「${surv.name}」压低嗓门提起墙外最近反复出现的反常动静。`).trim();
            const cRes = applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                threatId: activeThreat.id,
                channel: 'npc-check',
                clueKey: `npc_probe:${activeThreat.id}:${surv.id}`,
                sourceName: surv.name || surv.id,
                text: witnessText,
            });
            if (cRes.ok && !cRes.duplicate) {
                clueUnlocked = true;
                clueText = witnessText;
                addFavor(1);
            }
        }
        const msg = clueUnlocked
            ? `顺着话头细细套问，「${surv.name}」终于松口吐露了要害风声：${clueText}`
            : (checkRes.passed
                ? `「${surv.name}」所知的风声先前已经核实过了，需换个方向继续排查。`
                : `「${surv.name}」神色含糊地岔开了话题，一时没肯把墙外的异动说透。提升信任或明日再试。`);
        if (camp) {
            camp.lastSkillCheckOutcome = {
                kind: 'npc-probe',
                day: currentDay,
                survivorId: surv.id,
                survivorName: surv.name || surv.id,
                passed: checkRes.passed,
                clueUnlocked,
                clueText,
                stat: checkRes.stat,
                statLabel: checkRes.statLabel,
                outcomeBadge: checkRes.outcomeBadge,
                message: msg,
                threatId: activeThreat.id,
            };
        }
        summary = msg;
    } else {
        return { ok: false, reason: 'unknown-survivor-action', message: `未知成员互动指令：${action}` };
    }

    state.survivors.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, survivor: surv, summary };
}

// 7. 派工前置校验：凡登记在 survivors.byId 中的角色，仅 member 允许指派岗位
export function canAssignSurvivorToCamp(state, survivorId) {
    const surv = state?.survivors?.byId?.[survivorId];
    if (!surv) return { ok: true }; // 允许营长 lead 及初始占位成员
    if (surv.status !== 'member') {
        return {
            ok: false,
            reason: 'assign-non-member',
            message: `${surv.name} 当前状态为 ${surv.status}，非营地成员不可派工`,
        };
    }
    return { ok: true };
}

function findSurvivorByRef(state, nameOrId) {
    const key = String(nameOrId || '').trim();
    if (!key) return null;
    const byId = state?.survivors?.byId || {};
    if (byId[key]) return byId[key];
    for (const surv of Object.values(byId)) {
        if (surv.name === key) return surv;
    }
    return null;
}

export function parseFavorDelta(token) {
    const raw = String(token || '').trim();
    if (!raw) return null;
    if (/^[+-]?\d+$/.test(raw)) return Number.parseInt(raw, 10);
    if (Object.prototype.hasOwnProperty.call(FAVOR_WORD_DELTAS, raw)) return FAVOR_WORD_DELTAS[raw];
    return null;
}

// 8. 解析并结算正文中的 [surv:favor|角色|变化|原因]，复用 IGS stat-favor 单楼正向与每日负向上限
export function applyBodyFavorTags(state, config, tags, { favorTier = 'normal', strengthRev = 1 } = {}) {
    const limits = favorTierLimits(favorTier, strengthRev);
    const floorCap = limits.floor;
    const dailyCap = limits.daily;
    const currentDay = state.clock?.day || 1;
    const floorGainedById = new Map();
    const diagnostics = [];
    const applied = [];

    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'favor') continue;
        const parts = tag.parts || [];
        let [ref, deltaToken, reason = ''] = parts;
        if (parts.length >= 3 && (deltaToken === '好感' || deltaToken === '信任') && parseFavorDelta(parts[2]) != null) {
            deltaToken = parts[2];
            reason = parts[3] || '';
        }
        const surv = findSurvivorByRef(state, ref);
        if (!surv) {
            diagnostics.push({ code: 'favor-target-unknown', raw: tag.raw, message: `未知幸存者：${ref}` });
            continue;
        }
        if (surv.status === 'dead') {
            diagnostics.push({ code: 'favor-target-dead', raw: tag.raw, message: `${surv.name} 已死亡，忽略好感变化` });
            continue;
        }
        const rawDelta = parseFavorDelta(deltaToken);
        if (rawDelta == null) {
            diagnostics.push({ code: 'favor-delta-invalid', raw: tag.raw, message: `无效好感变化值：${deltaToken}` });
            continue;
        }

        if (!surv.daily || surv.daily.day !== currentDay) {
            surv.daily = { day: currentDay, gained: {}, dropped: 0 };
        }

        const before = Number(surv.dims.好感) || 0;
        let effective = rawDelta;
        let clamped = false;

        if (rawDelta > 0) {
            const floorUsed = floorGainedById.get(surv.id) || 0;
            const dailyUsed = surv.daily.gained.好感 || 0;
            const room = Math.max(0, Math.min(floorCap - floorUsed, dailyCap - dailyUsed));
            effective = Math.min(rawDelta, room);
            clamped = effective < rawDelta;
            floorGainedById.set(surv.id, floorUsed + effective);
            surv.daily.gained.好感 = dailyUsed + effective;
        } else if (rawDelta < 0) {
            const dropRoom = Math.max(0, FAVOR_DROP_DAILY_MAX - (surv.daily.dropped || 0));
            const absDrop = Math.min(-rawDelta, dropRoom);
            effective = -absDrop;
            clamped = absDrop < -rawDelta;
            surv.daily.dropped = (surv.daily.dropped || 0) + absDrop;
        }

        const after = clamp(before + effective, -100, 100);
        surv.dims.好感 = after;
        const becameHostile = checkGrudgeTransition(state, surv, config, reason || 'favor-drop-grudge');
        const stage = stageOf(after);
        const rec = {
            survivorId: surv.id,
            name: surv.name,
            before,
            after,
            requested: rawDelta,
            effective,
            clamped,
            stage: stage?.name || '无感',
            reason,
            becameHostile,
        };
        applied.push(rec);
        state.survivors.favorEvents.push(rec);
        if (clamped) {
            diagnostics.push({
                code: 'favor-floor-cap-clamped',
                survivorId: surv.id,
                requested: rawDelta,
                effective,
                floorCap,
                message: `${surv.name} 本回合好感变化被 stat-favor 上限截断（${rawDelta} → ${effective}）`,
            });
        }
    }

    return { applied, diagnostics };
}

// Phase 6：同伴个人心愿（Personal Quest）与挚友战斗被动（Bond Passive）
const PERSONAL_QUEST_TEMPLATES = Object.freeze([
    {
        kind: 'expedition_together',
        title: '并肩涉险',
        desc: '随队完成 1 次外部探险并安全返回',
        rewardAbility: 'dex',
    },
    {
        kind: 'repel_raid',
        title: '死守家园',
        desc: '与营地共同击退 1 次敌对袭击',
        rewardAbility: 'con',
    },
    {
        kind: 'build_facility',
        title: '安身立命',
        desc: '营地建成工坊、诊所或围墙中的任意一座',
        rewardAbility: 'wis',
    },
    {
        kind: 'reach_bond',
        title: '托付后背',
        desc: '好感提升至 30 以上建立生死信任',
        rewardAbility: 'str',
    },
]);

export function assignPersonalQuest(surv, seed = 'default') {
    if (!surv || surv.id === 'lead' || surv.personalQuest) return surv?.personalQuest || null;
    const role = `${surv.roleTitle || ''} ${surv.bio || ''}`;
    let picked = PERSONAL_QUEST_TEMPLATES[hashSeed(`${seed}|pq|${surv.id}`) % PERSONAL_QUEST_TEMPLATES.length];
    if (/医|药|诊/.test(role)) {
        picked = { kind: 'build_facility', title: '建起野战诊所', desc: '营地建成诊所、工坊或围墙', rewardAbility: 'wis' };
    } else if (/工|木|匠|电|修/.test(role)) {
        picked = { kind: 'build_facility', title: '打牢据点根基', desc: '营地建成工坊、围墙或诊所', rewardAbility: 'str' };
    } else if (/猎|斥候|哨|兵/.test(role)) {
        picked = { kind: 'expedition_together', title: '并肩涉险', desc: '随队完成 1 次外部探险并安全归队', rewardAbility: 'dex' };
    }
    surv.personalQuest = {
        id: `pq_${surv.id}_${picked.kind}`,
        kind: picked.kind,
        title: picked.title,
        desc: picked.desc,
        rewardAbility: picked.rewardAbility,
        completed: false,
        completedDay: null,
    };
    return surv.personalQuest;
}

export function evaluatePersonalQuests(state) {
    if (!state?.survivors?.byId) return [];
    const completedNow = [];
    const exps = Object.values(state.expeditions?.byId || {});
    const repelledRaids = (state.raids?.history || []).filter((r) => r && r.outcome === 'repelled').length;
    const builtKeyFacility = Object.values(state.camp?.lots || {}).some(
        (l) => l?.building && ['workshop', 'clinic', 'medical', 'wall', 'watchtower'].includes(l.building.buildingId),
    );
    const day = Number(state.clock?.day) || 1;
    const seed = state.startConfig?.seed || 'default';

    for (const surv of Object.values(state.survivors.byId)) {
        if (!surv || surv.id === 'lead' || surv.status !== 'member') continue;
        if (!surv.personalQuest) assignPersonalQuest(surv, seed);
        const pq = surv.personalQuest;
        if (!pq || pq.completed) continue;

        let done = false;
        if (pq.kind === 'expedition_together') {
            done = exps.some((e) => e && e.status === 'returned' && Array.isArray(e.squad) && e.squad.includes(surv.id));
        } else if (pq.kind === 'repel_raid') {
            done = repelledRaids >= 1;
        } else if (pq.kind === 'build_facility') {
            done = builtKeyFacility;
        } else if (pq.kind === 'reach_bond') {
            done = (Number(surv.dims?.好感) || 0) >= 30;
        }
        if (!done) continue;

        pq.completed = true;
        pq.completedDay = day;
        if (!surv.dims) surv.dims = { 好感: 0, 信任: 0 };
        surv.dims.好感 = clamp((Number(surv.dims.好感) || 0) + 12, -100, 100);
        surv.dims.信任 = clamp((Number(surv.dims.信任) || 0) + 10, -100, 100);
        if (!surv.abilities) surv.abilities = deriveDefaultAbilities(surv.id, seed);
        const abKey = pq.rewardAbility || 'con';
        surv.abilities[abKey] = Math.min(18, (Number(surv.abilities[abKey]) || 10) + 1);
        appendChronicleEntry(state, {
            id: `chr_pq_${surv.id}_${pq.id}`,
            kind: 'interaction',
            day,
            title: `第${day}天·${surv.name}达成心愿「${pq.title}」`,
            overview: `${surv.name}完成了个人心愿「${pq.title}」，对据点的归属感大幅提升。`,
            details: `${pq.desc}——愿望达成后，${surv.name}好感 +12、${ABILITY_LABEL_MAP[abKey] || abKey} +1。`,
            impact: `${surv.name} 好感+12、${ABILITY_LABEL_MAP[abKey] || abKey}+1`,
            participants: [surv.name],
            location: state.camp?.name || '据点',
            outcome: 'quest-completed',
            tags: ['同伴心愿', '羁绊'],
        });
        completedNow.push({ survivorId: surv.id, name: surv.name, quest: pq });
    }
    return completedNow;
}

// 信任 ≥ 30 同伴参战时为主角提供专属羁绊被动；≥ 60 提升同伴生命与普攻。
export function buildAllyBondPassive(survivor) {
    if (!survivor || survivor.id === 'lead' || survivor.status !== 'member') return null;
    const favor = Number(survivor.dims?.好感) || 0;
    if (favor < 30) return null;
    const safeId = `bond_${String(survivor.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const role = `${survivor.roleTitle || ''} ${survivor.bio || ''}`;
    if (/医|药|诊/.test(role)) {
        return {
            id: `${safeId}_heal`,
            name: `羁绊·${survivor.name}照护`,
            trigger: 'turn-end',
            effects: [{ op: 'heal', amount: 3, target: 'self' }],
            source: 'bond',
        };
    }
    if (/工|木|匠|铁|修|哨/.test(role)) {
        return {
            id: `${safeId}_guard`,
            name: `羁绊·${survivor.name}掩护`,
            trigger: 'battle-start',
            effects: [{ op: 'block', amount: 8, target: 'self' }],
            source: 'bond',
        };
    }
    return {
        id: `${safeId}_might`,
        name: `羁绊·${survivor.name}协击`,
        trigger: 'battle-start',
        effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }],
        source: 'bond',
    };
}

// 9. 将营地成员转为 IGS 战斗系统兼容的 skill-character 助战档案入口（供第 15 步直接参战）
export function buildSurvivorSkillCharacter(survivor, { bondBoost = false } = {}) {
    if (!survivor || typeof survivor !== 'object') {
        return { ok: false, reason: 'survivor-missing' };
    }
    if (survivor.status !== 'member') {
        return { ok: false, reason: 'survivor-not-member', message: '仅营地成员可生成助战档案' };
    }
    const ab = survivor.abilities || deriveDefaultAbilities(survivor.id);
    const str = Number(ab.str) || 10;
    const dex = Number(ab.dex) || 10;
    const con = Number(ab.con) || 10;
    const int = Number(ab.int) || 10;
    const wis = Number(ab.wis) || 10;
    const avg = (str + dex + con + int + wis + (Number(ab.cha) || 10)) / 6;
    const favor = Number(survivor.dims?.好感) || 0;
    const bonded = bondBoost || favor >= 60;
    const tier = avg >= 13.5 ? 'ace' : (avg >= 10.5 ? 'peer' : 'support');
    const hp = clamp(Math.round((40 + con * 3.5) * (bonded ? 1.12 : 1)), 35, 120);
    const speed = clamp(Math.round(70 + dex * 4), 40, 200);
    const tacticalPassives = allyTacticalPassives(survivor, ab);
    const safeId = `surv_${String(survivor.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 48);
    const action = (role, name, intent, effect, consumesItem) => ({
        id: `${safeId}_${consumesItem || role}`, role, name, intent, effects: [effect],
        ...(consumesItem ? { consumesItem, description: `消耗 1 份${name}` } : {}),
    });
    const tacticalSkills = [
        action('basic-attack', '普通攻击', 'attack', { op: 'damage', amount: bonded ? 6 : 5, target: 'enemy' }),
        action('basic-defend', '掩护防御', 'defend', { op: 'block', amount: 6, target: 'ally' }),
        action('firearm', '枪械射击', 'attack', { op: 'damage', amount: 11, target: 'enemy' }, 'ammo'),
        action('throw', '投掷手雷', 'attack', { op: 'damage', amount: 8, target: 'all-enemies' }, 'grenade'),
        action('throw', '投掷闪光弹', 'debuff', { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' }, 'flashbang'),
        ...[['bandage', '绷带', 7], ['meds', '药品', 10], ['stim', '止痛针', 9]].map(([item, label, amount]) =>
            action('heal-item', `战地救护·${label}`, 'heal', { op: 'heal', amount, target: 'ally' }, item)),
    ];
    const pct = (mult) => Math.round((mult - 1) * 100);
    const p = tacticalPassives;
    const profile = {
        kind: 'skill-character',
        v: 1,
        id: safeId,
        name: String(survivor.name || survivor.id).slice(0, 20),
        aliases: [String(survivor.id)],
        className: String(survivor.roleTitle || '废土协战者').slice(0, 12),
        tier,
        base: { hp, speed },
        // IGS 档案有严格字段白名单，战术元数据只随下方战斗载荷传给引擎。
        skills: tacticalSkills.map(({ role, consumesItem, ...skill }) => skill),
        passives: [
            {
                id: `${safeId}_grit`,
                name: '废土韧性',
                trigger: 'battle-start',
                description: `普攻+${pct(p.basicAttackMult)}% 防御+${pct(p.defendMult)}% 射击+${pct(p.firearmMult)}% 投掷+${pct(p.throwMult)}% 救护+${pct(p.healMult)}% 省弹率${Math.round(p.ammoSaveChance * 100)}%`,
                effects: [{ op: 'block', amount: 4, target: 'self' }],
            },
        ],
    };

    return { ok: true, profile, tacticalSkills, tacticalPassives };
}

const SURVIVOR_ABILITY_DISPLAY_ORDER = Object.freeze([
    ['str', '力量'],
    ['dex', '敏捷'],
    ['con', '体质'],
    ['int', '智力'],
    ['wis', '感知'],
    ['cha', '魅力'],
]);

const SURVIVOR_ABILITY_FALLBACK_SKILLS = Object.freeze({
    str: '近战突围',
    dex: '潜行避险',
    con: '荒原耐力',
    int: '器物检修',
    wis: '荒原侦察',
    cha: '废土交涉',
});

const SURVIVOR_STATUS_LABELS = Object.freeze({
    member: '营地成员',
    wild: '在野访客',
    visitor: '在野访客',
    guest: '暂居访客',
    hostile: '敌对',
    dead: '已故',
    left: '已离队',
    unmet: '未照面',
});

function resolveOccupationTemplateForRole(roleText = '') {
    const text = String(roleText || '').trim();
    if (!text) return null;
    if (/医|药|诊|护|草药|卫生/.test(text)) return getOccupationProfileTemplate('战地医护');
    if (/工兵|机械|机修|修理|电工|焊工|工程|铁匠|兵工|军|警|护卫/.test(text)) return getOccupationProfileTemplate('退役工兵');
    if (/斥候|侦察|猎|狙|哨|向导|拾荒客|流浪猎手/.test(text)) return getOccupationProfileTemplate('荒原斥候');
    if (/木工|泥瓦|木匠|工匠|建筑|农|厨|后勤/.test(text)) return getOccupationProfileTemplate('拾荒木工');
    const direct = getOccupationProfileTemplate(text);
    return direct && direct.occupation !== '废土幸存者' ? direct : null;
}

function tierWordForScore(score, rankIndex = 0) {
    const val = Number(score) || 10;
    if (val >= 14 || (rankIndex === 0 && val >= 13)) return '精通';
    if (val >= 11 || rankIndex <= 1) return '熟练';
    return '入门';
}

// 9b. 生存版人际关系面板单源投影：复用 survivor-engine 与 protagonist-profile 的权威六维与职业擅长，
// 确保正牌主角与所有幸存者（成员/访客）均能稳定展示六维雷达图、擅长项、状态与外貌，无需另造重复体系。
export function buildSurvivorRelationshipProfile(survivor, { seed = 'default' } = {}) {
    if (!survivor || typeof survivor !== 'object') return null;
    const isLead = survivor.id === 'lead';
    const id = String(survivor.id || survivor.name || '').trim();
    const name = String(survivor.name || survivor.id || '').trim();
    if (!name) return null;

    const fallbackAb = deriveDefaultAbilities(id || name, seed);
    const rawAb = (survivor.abilities && typeof survivor.abilities === 'object') ? survivor.abilities : {};
    const abilities = {};
    let abSum = 0;
    for (const [key] of SURVIVOR_ABILITY_DISPLAY_ORDER) {
        const parsed = Number(rawAb[key]);
        const score = Number.isFinite(parsed) && parsed >= 1 && parsed <= 30
            ? Math.round(parsed)
            : fallbackAb[key];
        abilities[key] = score;
        abSum += score;
    }
    const avg = abSum / SURVIVOR_ABILITY_DISPLAY_ORDER.length;

    const attributes = SURVIVOR_ABILITY_DISPLAY_ORDER.map(([key, label]) => {
        const score = abilities[key];
        const mod = Math.floor((score - 10) / 2);
        return {
            name: label,
            value: clamp(score * 5, 5, 100),
            display: `${score}（${mod >= 0 ? '+' : ''}${mod}）`,
        };
    });

    const role = String(
        survivor.roleTitle
        || survivor.occupation
        || survivor.role
        || survivor.occupationLabel
        || (isLead ? '营长' : '废土幸存者'),
    ).trim();
    const statusLabel = isLead
        ? '主角'
        : (SURVIVOR_STATUS_LABELS[survivor.status] || String(survivor.status || '同行'));

    const rankedAbilities = [...SURVIVOR_ABILITY_DISPLAY_ORDER]
        .map(([key]) => ({ key, score: abilities[key] }))
        .sort((a, b) => b.score - a.score);

    const skillNames = [];
    const seenSkills = new Set();
    const pushSkill = (rawName) => {
        const clean = String(rawName || '').trim();
        if (!clean || seenSkills.has(clean)) return;
        seenSkills.add(clean);
        skillNames.push(clean);
    };
    if (Array.isArray(survivor.specialties)) {
        for (const sp of survivor.specialties) {
            pushSkill(typeof sp === 'string' ? sp : sp?.name);
        }
    }
    if (Array.isArray(survivor.skills)) {
        for (const sk of survivor.skills) {
            pushSkill(typeof sk === 'string' ? sk : sk?.name);
        }
    }
    if (skillNames.length < 2) {
        const tpl = resolveOccupationTemplateForRole(`${role} ${survivor.bio || ''}`);
        if (tpl && Array.isArray(tpl.specialties)) {
            for (const sp of tpl.specialties) pushSkill(sp?.name);
        }
    }
    if (skillNames.length < 2) {
        for (const item of rankedAbilities) {
            pushSkill(SURVIVOR_ABILITY_FALLBACK_SKILLS[item.key]);
            if (skillNames.length >= 3) break;
        }
    }

    const strong = skillNames.slice(0, 4).map((skillName, index) => {
        const refScore = rankedAbilities[Math.min(index, rankedAbilities.length - 1)]?.score ?? Math.round(avg);
        return `${skillName} ${tierWordForScore(refScore, index)}`;
    });

    const rank = avg >= 13.5 ? '精英' : (avg >= 11.5 ? '老手' : '幸存者');
    const sheet = isLead
        ? { name, hero: true, strong, missing: strong.length === 0 }
        : { name, rank, strong, provisional: false };

    const rawFavor = survivor.dims?.好感 ?? survivor.favor;
    const rawTrust = survivor.dims?.信任 ?? survivor.trust;
    const favor = rawFavor !== undefined && rawFavor !== null && Number.isFinite(Number(rawFavor))
        ? Math.round(Number(rawFavor))
        : null;
    const trust = rawTrust !== undefined && rawTrust !== null && Number.isFinite(Number(rawTrust))
        ? Math.round(Number(rawTrust))
        : null;

    const stamina = Number.isFinite(Number(survivor.stamina)) ? clamp(Math.round(Number(survivor.stamina)), 0, 100) : null;
    const metrics = [];
    const stages = [];
    if (isLead) {
        if (stamina !== null) {
            metrics.push({ label: '体力', percent: stamina, display: String(stamina), colorKey: 'slot-2', sourceUid: 'igs-survival' });
        }
    } else {
        if (favor !== null) {
            const negative = favor < 0;
            metrics.push({
                label: '好感',
                percent: clamp(Math.abs(favor), 0, 100),
                display: String(favor),
                colorKey: negative ? 'cold' : 'like',
                sourceUid: 'igs-survival',
            });
            stages.push({ label: '关系阶段', value: stageOf(favor).name });
        }
        if (trust !== null) {
            metrics.push({
                label: '信任',
                percent: clamp(Math.max(0, trust), 0, 100),
                display: String(trust),
                colorKey: 'trust',
                sourceUid: 'igs-survival',
            });
        }
        if (stamina !== null) {
            metrics.push({ label: '体力', percent: stamina, display: String(stamina), colorKey: 'slot-2', sourceUid: 'igs-survival' });
        }
    }

    const appearance = getSurvivorDisplayAppearance(survivor);
    const bio = String(survivor.bio || survivor.profileSummary || '').trim();

    return {
        id,
        isLead,
        name,
        recipe: survivor.recipe,
        wounds: survivor.wounds,
        role,
        status: statusLabel,
        appearance,
        bio,
        favor,
        trust,
        abilities,
        attributes,
        sheet,
        metrics,
        stages,
    };
}

// 10. 只读关联数据库叙事表（按 survivorId + 姓名匹配），严格区分 read-error 与 no-data
export async function joinSurvivorNarrativeTable(survivorsState, readTableFn, options = {}) {
    const identity = { ...options, leadName: survivorsState?.byId?.lead?.name };
    if (typeof readTableFn !== 'function') {
        return {
            ok: false,
            status: 'read-error',
            reason: 'read-table-api-unavailable',
            message: '数据库只读叙事表读口不可用。',
            records: {},
        };
    }

    let raw;
    try {
        raw = await readTableFn();
    } catch (error) {
        return {
            ok: false,
            status: 'read-error',
            reason: error?.code || error?.reason || 'table-read-threw',
            message: String(error?.message || error || '读取叙事表异常'),
            records: {},
        };
    }

    if (!raw || raw.ok === false) {
        return {
            ok: false,
            status: 'read-error',
            reason: raw?.error?.code || raw?.reason || 'table-read-failed',
            message: String(raw?.error?.message || raw?.message || '叙事表读取失败'),
            records: {},
        };
    }

    const payload = raw.value ?? raw.data ?? raw.tables ?? raw;
    const sheets = [];
    if (payload && typeof payload === 'object') {
        for (const [k, v] of Object.entries(payload)) {
            if (!v || typeof v !== 'object') continue;
            if (Array.isArray(v.content)) {
                sheets.push({ key: k, name: String(v.name || k), rows: v.content });
            } else if (Array.isArray(v.rows)) {
                sheets.push({ key: k, name: String(v.name || k), rows: v.rows });
            }
        }
    }

    // 查找幸存者叙事表（表名含“幸存者”或“人物”或“角色”）
    const targetSheet = sheets.find((s) => /幸存者|survivor/i.test(s.name))
        || sheets.find((s) => /人物|角色|档案/.test(s.name))
        || null;

    if (!targetSheet || targetSheet.rows.length <= 1) {
        return {
            ok: true,
            status: 'no-data',
            reason: targetSheet ? 'survivor-table-empty' : 'survivor-table-missing',
            message: '当前分支叙事表中暂无幸存者条目。',
            records: {},
            unmatchedIds: Object.keys(survivorsState?.byId || {}),
        };
    }

    const headers = targetSheet.rows[0].map((h) => String(h ?? '').trim());
    const dataRows = targetSheet.rows.slice(1).map((row) => {
        const obj = {};
        for (let i = 0; i < headers.length; i += 1) {
            if (headers[i]) obj[headers[i]] = String(row?.[i] ?? '').trim();
        }
        return obj;
    });

    const records = {};
    const unmatchedIds = [];
    for (const surv of Object.values(survivorsState?.byId || {})) {
        if (isSurvivalGhostRecord(surv, identity)) continue;
        const found = dataRows.find((r) => {
            const idVal = r.survivorId || r['编号'] || r.ID || r.id || '';
            const nameVal = r['姓名'] || r['名字'] || r['角色'] || r.name || '';
            if (isSurvivalGhostRecord({ name: nameVal, description: Object.values(r).join('\n') }, identity)) return false;
            return (idVal && idVal === surv.id) || (nameVal && nameVal === surv.name);
        });
        if (found) {
            records[surv.id] = {
                survivorId: surv.id,
                name: surv.name,
                tableName: targetSheet.name,
                fields: found,
            };
        } else {
            unmatchedIds.push(surv.id);
        }
    }

    return {
        ok: true,
        status: Object.keys(records).length > 0 ? 'ok' : 'no-data',
        reason: Object.keys(records).length > 0 ? null : 'no-matching-rows',
        tableName: targetSheet.name,
        records,
        unmatchedIds,
    };
}

export function deriveCompanionRecipeFromText({ name = '', roleTitle = '', appearance = '', gender = null, seed = 'companion', kitId = 'wasteland-v3' } = {}) {
    const kit = getSpriteKitById(kitId) || getSpriteKitById();
    const appearanceText = [kit.kitId === 'wasteland-v3' && name, roleTitle, appearance]
        .filter(Boolean).join('，').replace(/[他她]/g, '');
    // rollRecipe 从实际清单取 kitVersion，不再用硬编码男装作跨套件兜底。
    return rollRecipe(kit, { seed: `${seed}|${name}|${roleTitle}`, gender, appearanceText }).recipe;
}

const LEAD_ALIAS_SET = new Set(['lead', '主角', '营长', '你', '我', '玩家']);

// 解析并应用正文中的 [surv:companion|姓名|职业身份|外貌简述|可选性别|可选简介] / [surv:recruit|...] / [surv:meet|...] 标签
// 仅在序章尚未建营且正式成员 < 2 时允许第一个同伴按剧情直招破冰；建营后或满 2 人起强制走魅力/口才检定（未过留在营地外围作在野访客）
export function applyBodyCompanionTags(state, config, tags = [], ctx = {}) {
    const joined = [];
    const met = [];
    const persuasionChecks = [];
    const diagnostics = [];
    if (!state) return { ok: true, joined, met, persuasionChecks, diagnostics };
    if (!state.survivors) state.survivors = createInitialSurvivorsState();
    const byId = state.survivors.byId || {};
    const identity = companionIdentity(state, config, ctx);
    const leadName = String(identity.leadName || '').trim();
    const sessionSeed = String(state.startConfig?.seed || 'default');
    const configuredKitId = config?.spriteKit?.id || 'wasteland-v3';
    const currentDay = Number(state.clock?.day) || 1;

    const countFormalMembers = () => Object.values(state.survivors.byId || {}).filter(
        (s) => s && s.status === 'member',
    ).length;

    for (const tag of Array.isArray(tags) ? tags : []) {
        const kind = String(tag?.kind || (typeof tag === 'string' && tag.match(/^\[surv:(\w+)\|/i)?.[1]) || '').toLowerCase();
        if (kind !== 'companion' && kind !== 'recruit' && kind !== 'meet') continue;
        const parts = Array.isArray(tag?.parts)
            ? tag.parts
            : String(tag || '').replace(/^\[surv:(?:companion|recruit|meet)\|/i, '').replace(/\]$/, '').split('|').map((s) => s.trim());
        const name = String(parts[0] || '').trim().slice(0, 32);
        if (!name || LEAD_ALIAS_SET.has(name) || (leadName && name === leadName)) {
            diagnostics.push({ code: 'companion-tag-invalid-name', tag: tag?.raw || '', message: `忽略无效同伴名称：${name || '空'}` });
            continue;
        }
        const roleTitle = String(parts[1] || '荒原同伴').trim().slice(0, 40) || '荒原同伴';
        const appearance = String(parts[2] || '').trim().slice(0, 200);
        // 原协议第 4 段为简介，只在整段是性别值时才按新协议读取。
        const explicitGender = normalizeSpriteGender(parts[3]);
        const bio = String(parts[explicitGender ? 4 : 3] || '').trim().slice(0, 240);
        if (isPromptExampleGhostSurvivor({ name, appearance, bio }, identity)) {
            diagnostics.push({
                code: 'companion-tag-prompt-example-ghost',
                message: '已忽略占位或宿主人设同伴标签',
            });
            continue;
        }

        let surv = byId[name]
            || Object.values(byId).find((s) => s && s.id !== 'lead' && (s.name === name || s.id === name))
            || null;
        if (isSurvivalGhostRecord(surv, identity)) continue;
        if (surv && surv.status === 'dead') {
            diagnostics.push({ code: 'companion-dead', tag: tag?.raw || '', message: `角色「${name}」已死亡，忽略入队标签` });
            continue;
        }
        if (surv && surv.status === 'hostile' && kind !== 'meet') {
            diagnostics.push({ code: 'companion-hostile', tag: tag?.raw || '', message: `角色「${name}」与营地敌对，无法直接入队` });
            continue;
        }

        const gender = explicitGender || normalizeSpriteGender(surv?.gender) || normalizeSpriteGender(surv?.recipe?.gender)
            || inferGenderFromText(`${roleTitle}，${appearance}`.replace(/[他她]/g, ''));
        const isNew = !surv;
        const wasMember = Boolean(surv && surv.status === 'member');
        const isPrologueIcebreaker = !state.camp?.established && countFormalMembers() < 2;

        if (!surv) {
            const generatedId = `comp_${hashSeed(`${sessionSeed}|${name}`).toString(36).slice(0, 7)}`;
            const initialStatus = (kind === 'meet' || !isPrologueIcebreaker) ? 'wild' : 'member';
            surv = ensureSurvivorRecord(state, generatedId, {
                name,
                status: initialStatus,
                roleTitle,
                gender,
                favor: initialStatus === 'member' ? 25 : 10,
                trust: initialStatus === 'member' ? 20 : 8,
            });
            surv.metTurnId = ctx.turnId || null;
        }

        if (name) surv.name = name;
        if (parts[1]) surv.roleTitle = roleTitle;
        if (appearance) {
            surv.narrativeAppearance = appearance;
            surv.rawAppearance = appearance;
            surv.appearance = appearance;
        }
        if (bio) surv.bio = bio;
        if (!surv.recipe) {
            surv.recipe = deriveCompanionRecipeFromText({ name: surv.name, roleTitle: surv.roleTitle, appearance, gender, seed: `${sessionSeed}|${surv.id}`, kitId: configuredKitId });
            surv.gender = gender || normalizeSpriteGender(surv.recipe?.gender);
        } else if (gender) {
            setSurvivorSprite(surv, surv.recipe, gender);
        }
        attachFixedSpriteDescription(surv);

        if (kind === 'meet') {
            if (surv.status === 'unmet') surv.status = 'wild';
            met.push(surv);
        } else if (wasMember) {
            // 已是营地正式成员：仅刷新外貌/简介，不再重复检定
            if (!surv.recruitedDay) surv.recruitedDay = currentDay;
        } else if (isPrologueIcebreaker) {
            // 序章尚未建营且不足 2 人：允许首位序章同伴按剧情破冰入伙，避免建营前置条件死锁
            surv.status = 'member';
            if (!surv.recruitedDay) surv.recruitedDay = currentDay;
            assignPersonalQuest(surv, sessionSeed);
            if (surv.dims) {
                surv.dims.好感 = Math.max(Number(surv.dims.好感) || 0, 25);
                surv.dims.信任 = Math.max(Number(surv.dims.信任) || 0, 20);
            }
            joined.push(surv);
        } else {
            // 营地已建立（或已满 2 人）：强制过魅力/口才检定，未通过留在营地外围作在野访客
            const checkRes = evaluateRecruitPersuasionCheck(state, surv, {
                day: currentDay,
                attempt: surv.recruitAttempts || 0,
                seed: ctx?.persuasionSeed,
                rollOverride: ctx?.rollOverride,
                extraOffer: ctx?.extraOffer,
                offerBonus: ctx?.offerBonus,
                dc: ctx?.dc,
                getAbilityScore: ctx?.getAbilityScore || null,
            });
            surv.lastPersuasionCheck = checkRes;
            surv.recruitAttempts = (Number(surv.recruitAttempts) || 0) + 1;
            persuasionChecks.push({ survivorId: surv.id, name: surv.name, check: checkRes });

            if (checkRes.ok) {
                surv.status = 'member';
                if (!surv.recruitedDay) surv.recruitedDay = currentDay;
                assignPersonalQuest(surv, sessionSeed);
                if (surv.dims) {
                    surv.dims.好感 = Math.max(Number(surv.dims.好感) || 0, 20);
                    surv.dims.信任 = Math.max(Number(surv.dims.信任) || 0, 15);
                }
                if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
                state.pendingBriefLines.push(`[口才交涉成功] ${surv.name}正式入队（${checkRes.breakdown}）`);
                joined.push(surv);
            } else {
                surv.status = 'wild';
                if (!surv.dims || typeof surv.dims !== 'object') surv.dims = { 好感: 0, 信任: 0, 愧疚: 0 };
                surv.dims.好感 = clamp((Number(surv.dims.好感) || 0) + 2, -100, 100);
                if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
                state.pendingBriefLines.push(`[在野访客] ${surv.name}暂未入队（${checkRes.breakdown}），已留在营地外围`);
                diagnostics.push({
                    code: 'companion-persuasion-failed',
                    survivorId: surv.id,
                    name: surv.name,
                    tag: tag?.raw || '',
                    persuasionCheck: checkRes,
                    failAdvice: checkRes.failAdvice,
                    message: `【口才交涉未通过】${surv.name}暂留营地外围作在野访客（${checkRes.breakdown}）。${checkRes.failAdvice}`,
                });
                met.push(surv);
            }
        }
    }

    if (state.camp) {
        const memberTotal = Object.values(state.survivors.byId || {}).filter((s) => s && s.status === 'member').length;
        state.camp.memberCount = Math.max(1, memberTotal);
    }

    return { ok: true, joined, met, persuasionChecks, diagnostics };
}
