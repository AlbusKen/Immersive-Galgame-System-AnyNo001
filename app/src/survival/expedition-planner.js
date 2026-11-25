// 外出规划、本地遭遇战桥接与小队代行结算引擎（设计第 11 节 / 计划第 15 节）。
// 严禁导入 visual、host、core；全部节点规划与代行结算均为纯函数，重放严格确定。

import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { applySurvivorMeet, applySurvivorWounds, buildSurvivorSkillCharacter, deriveDefaultAbilities } from './survivor-engine.js';
import { TIME_SLOTS } from './clock.js';
import { buildWastelandV1Kit } from './sprite/kits.js';
import { rollRecipe } from './sprite/recipe.js';

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashFnv1a(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const DANGER_LEVEL_MAP = Object.freeze({ low: 1, medium: 2, high: 3, extreme: 4 });

function normalizeDangerLevel(danger) {
    if (typeof danger === 'string' && Object.prototype.hasOwnProperty.call(DANGER_LEVEL_MAP, danger)) {
        return DANGER_LEVEL_MAP[danger];
    }
    const n = Number(danger);
    return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

function dangerToTier(danger) {
    const d = normalizeDangerLevel(danger);
    if (d <= 1) return 'weak';
    if (d === 2) return 'normal';
    if (d === 3) return 'elite';
    return 'boss';
}

// 计划第 15 节约定：combatId = hash(turnId|expId|index)
export function computeExpeditionCombatId(turnId, expId, index) {
    const hex = hashFnv1a(`${String(turnId || 't0')}|${String(expId || 'exp')}|${Number(index) || 0}`)
        .toString(16)
        .padStart(8, '0');
    return `surv_cbt_${hex}`;
}

function weightedPick(list, rand) {
    const total = list.reduce((s, x) => s + Math.max(1, Number(x.weight) || 1), 0);
    let r = rand() * total;
    for (const item of list) {
        r -= Math.max(1, Number(item.weight) || 1);
        if (r <= 0) return item;
    }
    return list[list.length - 1] || null;
}

function rollLootBundle(dest, rand, mult = 1) {
    const out = {};
    const table = Array.isArray(dest?.lootTable) ? dest.lootTable : [];
    if (!table.length) return out;
    const rolls = 1 + (rand() < 0.55 ? 1 : 0);
    for (let i = 0; i < rolls; i += 1) {
        const entry = weightedPick(table, rand);
        if (!entry) continue;
        const span = Math.max(0, entry.max - entry.min);
        const amt = Math.max(1, Math.round((entry.min + Math.floor(rand() * (span + 1))) * mult));
        out[entry.resource] = (out[entry.resource] || 0) + amt;
    }
    return out;
}

const SURVIVOR_NAME_POOL = Object.freeze(['林晚', '周野', '沈青', '老陈', '阿九', '江宁', '韩澈', '白露', '唐骁', '许禾']);

// 确定性外出规划：planExpedition(dest, squad, clock, seed = turnId|expId)
export function planExpedition(dest, squad = [], clock = { day: 1, slotIndex: 0 }, seed = 't0|exp0') {
    if (!dest || typeof dest !== 'object') {
        return { ok: false, reason: 'destination-missing', nodes: [] };
    }
    const seedStr = String(seed || 't0|exp0');
    const [turnIdPart, expIdPart] = seedStr.includes('|') ? seedStr.split('|') : ['t0', seedStr];
    const rand = createPrng(`plan|${seedStr}|${dest.id}`);
    const nodeCount = Math.min(4, Math.max(2, (Number(dest.travelSlots) || 1) + 1));
    const danger = normalizeDangerLevel(dest.danger);
    const enemyChance = Math.min(0.85, 0.25 + danger * 0.14);
    const survChance = Number.isFinite(dest.survivorChance) ? dest.survivorChance : 0.25;
    const nodes = [];

    let hasEnemy = false;
    let hasLoot = false;

    for (let index = 0; index < nodeCount; index += 1) {
        const roll = rand();
        let kind;
        if (index === nodeCount - 1 && !hasLoot) {
            kind = 'loot';
        } else if (index === 0 && danger >= 2 && roll < enemyChance) {
            kind = 'enemy';
        } else if (roll < enemyChance && !hasEnemy && Array.isArray(dest.enemyPool) && dest.enemyPool.length > 0) {
            kind = 'enemy';
        } else if (roll < enemyChance + survChance) {
            kind = 'survivor';
        } else {
            kind = 'loot';
        }

        if (kind === 'enemy') {
            hasEnemy = true;
            const pool = Array.isArray(dest.enemyPool) && dest.enemyPool.length ? dest.enemyPool : ['荒原掠夺者'];
            const enemyName = pool[Math.floor(rand() * pool.length) % pool.length];
            const tier = dangerToTier(danger);
            const combatId = computeExpeditionCombatId(turnIdPart, expIdPart, index);
            const rewardLoot = rollLootBundle(dest, rand, 1.15);
            nodes.push({
                index,
                kind: 'enemy',
                title: `遭遇敌情：${enemyName}`,
                enemyName,
                enemyTier: tier,
                danger,
                combatId,
                rewardLoot,
                resolved: false,
                outcome: null,
                brief: `在${dest.name}节点#${index + 1}遭遇${enemyName}（危险档 ${tier}，战斗ID ${combatId}）。`,
            });
        } else if (kind === 'survivor') {
            const sHash = hashFnv1a(`${seedStr}|surv|${index}`).toString(36).slice(0, 6);
            const survivorId = `s_${sHash}`;
            const name = SURVIVOR_NAME_POOL[Math.floor(rand() * SURVIVOR_NAME_POOL.length) % SURVIVOR_NAME_POOL.length];
            const kit = buildWastelandV1Kit();
            const recipe = rollRecipe(kit, { seed: `${seedStr}|${survivorId}` }).recipe;
            nodes.push({
                index,
                kind: 'survivor',
                title: `偶遇幸存者：${name}`,
                survivorId,
                survivorName: name,
                recipe,
                resolved: false,
                brief: `在${dest.name}节点#${index + 1}发现幸存者「${name}」（${survivorId}），可选择接触或绕行。`,
            });
        } else {
            hasLoot = true;
            const loot = rollLootBundle(dest, rand, 1);
            const lootText = Object.entries(loot).map(([k, v]) => `${k}+${v}`).join('、') || '零散补给';
            nodes.push({
                index,
                kind: 'loot',
                title: `搜刮点：${dest.name}补给`,
                loot,
                resolved: false,
                brief: `在${dest.name}节点#${index + 1}发现可搜刮物资（${lootText}）。`,
            });
        }
    }

    return {
        ok: true,
        seed: seedStr,
        destId: dest.id,
        destName: dest.name,
        danger,
        travelSlots: Number(dest.travelSlots) || 1,
        squad: Array.isArray(squad) ? [...squad] : [],
        departedAt: { day: clock.day || 1, slotIndex: clock.slotIndex || 0 },
        nodes,
    };
}

function getSlotTotal(clock) {
    if (Number.isInteger(clock?.totalSlots)) return clock.totalSlots;
    const slot = Number.isInteger(clock?.slot) ? clock.slot : (Number(clock?.slotIndex) || 0);
    return ((Number(clock?.day) || 1) - 1) * TIME_SLOTS.length + slot;
}

function computeSquadPower(state, squadIds, getAbilityScore) {
    let total = 0;
    for (const id of squadIds) {
        const surv = state?.survivors?.byId?.[id];
        const ab = surv?.abilities || deriveDefaultAbilities(id, state?.startConfig?.seed || 'default');
        const str = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'str') : null) ?? ab.str ?? 10;
        const dex = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'dex') : null) ?? ab.dex ?? 10;
        const con = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'con') : null) ?? ab.con ?? 10;
        const woundPenalty = (surv?.wounds?.length || 0) * 6;
        total += Math.max(8, str * 1.4 + dex * 1.1 + con * 1.0 - woundPenalty);
    }
    return Math.round(total);
}

// 1. expedition-depart: 主角亲征（立即进入节点流）或小队代行（登记 ETA 到期程序结算）
export function applyExpeditionDepart(state, config, op, ctx = {}) {
    if (!state.expeditions) state.expeditions = { byId: {}, ops: [] };
    const dest = (config?.destinations || []).find((d) => d.id === op.destId);
    if (!dest) {
        return { ok: false, reason: 'destination-not-found', message: `未知目的地：${op.destId}` };
    }
    if (state.expeditions.byId[op.expId]) {
        return { ok: false, reason: 'expedition-already-exists', message: `外出任务 ${op.expId} 已存在` };
    }

    const squad = Array.from(new Set([op.leader, ...(Array.isArray(op.squad) ? op.squad : [])].filter(Boolean)));
    // 校验出征成员状态（非 lead 的已登记角色必须是存活 member 且未在另一支在途小队）
    for (const mId of squad) {
        if (mId === 'lead') continue;
        const surv = state.survivors?.byId?.[mId];
        if (surv && surv.status !== 'member') {
            return { ok: false, reason: 'expedition-non-member', message: `${surv.name} 不是营地成员，无法派遣` };
        }
        for (const existing of Object.values(state.expeditions.byId)) {
            if (existing.status === 'active' && existing.squad.includes(mId)) {
                return { ok: false, reason: 'member-already-on-expedition', message: `${mId} 已在另一支外出小队中` };
            }
        }
    }

    // 临时解除出征人员营地岗位
    for (const mId of squad) {
        if (state.camp?.assignments && Object.prototype.hasOwnProperty.call(state.camp.assignments, mId)) {
            delete state.camp.assignments[mId];
        }
    }

    const seed = `${ctx.turnId || 't0'}|${op.expId}`;
    const plan = planExpedition(dest, squad, state.clock, seed);
    const isDelegated = op.leader !== 'lead';
    const nowSlot = getSlotTotal(state.clock);
    const etaSlot = nowSlot + Math.max(1, dest.travelSlots || 1);

    const record = {
        expId: op.expId,
        destId: dest.id,
        destName: dest.name,
        leader: op.leader,
        squad,
        mode: isDelegated ? 'delegated' : 'led',
        status: 'active', // 'active' | 'returned' | 'failed'
        seed,
        departedTurnId: ctx.turnId || 't0',
        departedSlot: nowSlot,
        etaSlot,
        currentNodeIndex: 0,
        nodes: plan.nodes,
        collectedLoot: {},
        pendingEncounter: null,
        summary: '',
    };

    // 若为主角亲征且首节点是 enemy，立即准备本地遭遇战上下文（附带助战成员 skill-character）
    if (!isDelegated && record.nodes[0]?.kind === 'enemy') {
        record.pendingEncounter = buildEncounterContext(state, record, record.nodes[0]);
    }

    state.expeditions.byId[op.expId] = record;
    state.expeditions.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    if (!isDelegated && record.nodes[0]) {
        state.pendingBriefLines.push(record.nodes[0].brief);
    } else if (isDelegated) {
        state.pendingBriefLines.push(`外派小队（${squad.join('、')}）已出发前往${dest.name}，预计 ${dest.travelSlots} 段后归队。`);
    }

    return { ok: true, expedition: record };
}

export function buildEncounterContext(state, expedition, node) {
    const allies = [];
    for (const mId of expedition.squad || []) {
        if (mId === 'lead') continue;
        const surv = state?.survivors?.byId?.[mId];
        if (!surv || surv.status !== 'member') continue;
        const built = buildSurvivorSkillCharacter(surv);
        if (built.ok) allies.push(built.profile);
    }
    return {
        expId: expedition.expId,
        destId: expedition.destId,
        destName: expedition.destName,
        nodeIndex: node.index,
        combatId: node.combatId,
        enemyName: node.enemyName,
        enemyTier: node.enemyTier,
        danger: node.danger,
        allies,
        resolved: false,
    };
}

function advanceExpeditionNode(state, expedition) {
    expedition.pendingEncounter = null;
    const nextIdx = expedition.currentNodeIndex + 1;
    if (nextIdx >= expedition.nodes.length) {
        expedition.status = 'returned';
        expedition.summary = `完成${expedition.destName}探索并安全归队。`;
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(expedition.summary);
        return;
    }
    expedition.currentNodeIndex = nextIdx;
    const nextNode = expedition.nodes[nextIdx];
    if (nextNode?.kind === 'enemy') {
        expedition.pendingEncounter = buildEncounterContext(state, expedition, nextNode);
    }
    if (nextNode?.brief) {
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(nextNode.brief);
    }
}

// 2. expedition-choice: 推进主角亲征中的节点选择（loot / survivor / enemy 绕行或迎战）
export function applyExpeditionChoice(state, config, op, ctx = {}) {
    const exp = state.expeditions?.byId?.[op.expId];
    if (!exp) return { ok: false, reason: 'expedition-not-found', message: `外出任务不存在：${op.expId}` };
    if (exp.status !== 'active') return { ok: false, reason: 'expedition-not-active', message: '该探索任务已结束' };
    if (exp.mode !== 'led') return { ok: false, reason: 'expedition-is-delegated', message: '小队代行任务到点自动结算，不支持手动节点选择' };
    if (op.index !== exp.currentNodeIndex) {
        return { ok: false, reason: 'expedition-node-mismatch', message: `当前节点为 #${exp.currentNodeIndex}，请求为 #${op.index}` };
    }

    const node = exp.nodes[op.index];
    if (!node || node.resolved) return { ok: false, reason: 'node-already-resolved' };

    const choice = String(op.choice || '').trim();
    if (node.kind === 'loot') {
        if (choice !== 'skip') {
            for (const [resId, amt] of Object.entries(node.loot || {})) {
                applyResourceChange(state.camp, config, resId, amt);
                exp.collectedLoot[resId] = (exp.collectedLoot[resId] || 0) + amt;
            }
        }
        node.resolved = true;
        node.choice = choice;
        advanceExpeditionNode(state, exp);
    } else if (node.kind === 'survivor') {
        if (choice !== 'ignore' && choice !== 'skip') {
            applySurvivorMeet(state, config, {
                v: 1,
                op: 'survivor-meet',
                survivorId: node.survivorId,
                name: node.survivorName,
                recipe: node.recipe,
            }, ctx);
        }
        node.resolved = true;
        node.choice = choice;
        advanceExpeditionNode(state, exp);
    } else if (node.kind === 'enemy') {
        if (choice === 'flee' || choice === 'bypass') {
            node.resolved = true;
            node.choice = choice;
            node.outcome = 'flee';
            advanceExpeditionNode(state, exp);
        } else {
            // 迎战：保持 pendingEncounter 等待本地战斗战报 combat-report 回执
            exp.pendingEncounter = buildEncounterContext(state, exp, node);
            node.choice = choice;
        }
    }

    state.expeditions.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, expedition: exp, node };
}

// 3. combat-report: 回写参战幸存者伤势，并闭环对应 enemy 节点与战利品
export function applyCombatReportOp(state, config, op, ctx = {}) {
    // 1) 回写参战幸存者伤势（支持数组 [{ survivorId, label, severity, dead }] 或映射 { s_id: [...] }）
    const wounds = op.wounds;
    if (Array.isArray(wounds)) {
        for (const item of wounds) {
            if (item && typeof item === 'object' && item.survivorId) {
                applySurvivorWounds(state, item.survivorId, [item.label || item.kind || '战伤'], { dead: Boolean(item.dead) });
            }
        }
    } else if (wounds && typeof wounds === 'object') {
        for (const [survId, info] of Object.entries(wounds)) {
            if (Array.isArray(info)) {
                applySurvivorWounds(state, survId, info, { dead: false });
            } else if (info && typeof info === 'object') {
                applySurvivorWounds(state, survId, info.labels || [info.label || '战伤'], { dead: Boolean(info.dead) });
            }
        }
    }

    // 2) 若 combatId 命中任何活跃探索的 enemy 节点，推进节点并发放战利品
    let matchedExp = null;
    for (const exp of Object.values(state.expeditions?.byId || {})) {
        if (exp.status !== 'active') continue;
        const node = exp.nodes[exp.currentNodeIndex];
        if (!node || node.kind !== 'enemy' || node.combatId !== op.combatId) continue;
        matchedExp = exp;
        node.resolved = true;
        node.outcome = op.outcome;
        node.reportId = op.reportId;

        if (op.outcome === 'victory') {
            for (const [resId, amt] of Object.entries(node.rewardLoot || {})) {
                applyResourceChange(state.camp, config, resId, amt);
                exp.collectedLoot[resId] = (exp.collectedLoot[resId] || 0) + amt;
            }
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`在${exp.destName}击败${node.enemyName}（战报 ${op.reportId}），继续推进。`);
            advanceExpeditionNode(state, exp);
        } else if (op.outcome === 'flee') {
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`在${exp.destName}与${node.enemyName}交锋后脱身撤离（战报 ${op.reportId}）。`);
            advanceExpeditionNode(state, exp);
        } else {
            exp.status = 'failed';
            exp.pendingEncounter = null;
            exp.summary = `在${exp.destName}不敌${node.enemyName}，小队被迫中止探索撤回营地。`;
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(exp.summary);
        }
        break;
    }

    return { ok: true, matchedExpedition: matchedExp };
}

// 4. 小队代行到期结算：按战力分 × 危险档位确定性结算收获与伤亡，并在下一回合 brief 中输出归队报告
export function settleDueDelegatedExpeditions(state, config, { getAbilityScore = null } = {}) {
    const nowSlot = getSlotTotal(state.clock);
    const settledList = [];
    const resDefs = getResourceDefsMap(config);

    for (const exp of Object.values(state.expeditions?.byId || {})) {
        if (exp.status !== 'active' || exp.mode !== 'delegated') continue;
        if (nowSlot < exp.etaSlot) continue;

        const dest = (config?.destinations || []).find((d) => d.id === exp.destId);
        const danger = normalizeDangerLevel(dest?.danger);
        const power = computeSquadPower(state, exp.squad, getAbilityScore);
        const threshold = danger * 30;
        const ratio = power / Math.max(1, threshold);
        const rand = createPrng(`delegate|${exp.seed}|${exp.etaSlot}`);

        const successRoll = rand();
        const winChance = Math.min(0.95, Math.max(0.2, 0.45 + (ratio - 0.8) * 0.45));
        const succeeded = successRoll <= winChance;

        const lootMult = succeeded ? Math.min(1.5, 0.75 + ratio * 0.35) : 0.35;
        const loot = dest ? rollLootBundle(dest, rand, lootMult) : {};
        for (const [resId, amt] of Object.entries(loot)) {
            applyResourceChange(state.camp, config, resId, amt);
            exp.collectedLoot[resId] = (exp.collectedLoot[resId] || 0) + amt;
        }

        // 伤亡由程序按危险度与战力比确定性掷定
        const casualties = [];
        const woundRisk = Math.max(0.05, Math.min(0.75, (succeeded ? 0.12 : 0.45) + (danger - ratio) * 0.1));
        for (const mId of exp.squad) {
            if (rand() < woundRisk) {
                const lethal = !succeeded && danger >= 4 && rand() < 0.25;
                applySurvivorWounds(state, mId, [lethal ? '重创身亡' : '外出负伤'], { dead: lethal });
                casualties.push({ survivorId: mId, dead: lethal });
            }
        }

        exp.status = 'returned';
        const lootSummary = Object.entries(loot)
            .map(([id, amt]) => `${resDefs.get(id)?.name || id}+${amt}`)
            .join('、') || '无收获';
        const casSummary = casualties.length
            ? `，伤亡：${casualties.map((c) => `${c.survivorId}(${c.dead ? '阵亡' : '负伤'})`).join('、')}`
            : '，全员无伤';
        exp.summary = `外派小队从${exp.destName}归队（${succeeded ? '顺利' : '遇险'}，带回：${lootSummary}${casSummary}）。`;
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(exp.summary);
        settledList.push({ expId: exp.expId, succeeded, loot, casualties, summary: exp.summary });
    }

    return settledList;
}
