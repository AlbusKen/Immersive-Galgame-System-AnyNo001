// 导演的任务内容已经随 quest-start 落盘。这里仅建立调查进度和搜救目的地的关联。

import { applyResourceChange } from './camp-engine.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { ensureSurvivorRecord, assignPersonalQuest } from './survivor-engine.js';

function resolveQuestResourceKey(camp, resId) {
    if (resId === 'meds' && camp?.resources
        && !Object.prototype.hasOwnProperty.call(camp.resources, 'meds')
        && Object.prototype.hasOwnProperty.call(camp.resources, 'medicine')) {
        return 'medicine';
    }
    return resId;
}

export function createInitialQuestsState() {
    return {
        byId: {},
        order: [],
        completed: [],
        ops: [],
    };
}

export function ensureQuestsState(state) {
    if (!state || typeof state !== 'object') return createInitialQuestsState();
    if (!state.quests || !state.quests.byId) {
        state.quests = createInitialQuestsState();
    }
    return state.quests;
}

export function buildInvestigationChain({ op, day, questId }) {
    const witness = op.steps.find(step => step.kind === 'npc_ask');
    return {
        id: questId,
        kind: 'investigation',
        title: op.title,
        shortLabel: op.shortLabel,
        summary: op.summary,
        victimName: op.victimName || '',
        witnessId: witness?.npcId ?? null,
        witnessName: witness?.npcName || '',
        startedDay: day,
        deadlineDay: day + op.deadlineDays,
        status: 'active',
        steps: op.steps.map((step, order) => ({
            ...step, id: `s${order + 1}`, order, completed: false, completedDay: null,
        })),
        currentStepIndex: 0,
        cluesLog: [],
        expeditionDest: {
            ...structuredClone(op.expeditionDest),
            id: `quest_${questId}`,
            questId,
            isQuestRescue: true,
            survivorChance: op.recruitsSurvivor ? 0.95 : 0,
        },
        rewardResources: { ...op.rewardResources },
        penaltyResources: { ...op.penaltyResources },
        recruitsSurvivor: op.recruitsSurvivor,
        threatClueOnResolve: op.threatClueOnResolve,
        resolvedDay: null,
        resolutionNote: '',
        igsClimaxPending: false,
    };
}

export function applyQuestStartOp(state, op = {}) {
    const quests = ensureQuestsState(state);
    const day = Number(state.clock?.day) || 1;
    const questId = op.questId || `qc_d${day}_${quests.order.length + 1}`;
    const chain = buildInvestigationChain({ op, day, questId });
    quests.byId[questId] = chain;
    quests.order.push(questId);
    quests.ops.push({ ...op, questId });
    return { ok: true, quest: chain };
}

// 实地勘查某个分区地面物证 / 完成某步调查线索
export function applyQuestStepOp(state, op = {}) {
    const quests = ensureQuestsState(state);
    const quest = quests.byId[op.questId];
    if (!quest || quest.status !== 'active') {
        return { ok: false, reason: 'quest-not-active', message: '该调查任务已结束或不存在。' };
    }
    const step = (quest.steps || []).find((s) => s.id === op.stepId)
        || quest.steps?.[quest.currentStepIndex];
    if (!step) {
        return { ok: false, reason: 'step-not-found', message: '未找到对应线索点。' };
    }
    if (step.completed) {
        return { ok: true, alreadyDone: true, quest, step };
    }
    const day = Number(state?.clock?.day) || 1;
    step.completed = true;
    step.completedDay = day;
    quest.cluesLog.push({
        stepId: step.id,
        zoneId: step.zoneId,
        markerLabel: step.markerLabel,
        text: step.discoveryText,
        day,
    });

    const nextIdx = quest.steps.findIndex((s) => !s.completed);
    if (nextIdx === -1) {
        quest.currentStepIndex = quest.steps.length;
        quest.status = 'expedition_unlocked';
    } else {
        quest.currentStepIndex = nextIdx;
    }
    quests.ops.push({ ...op, stepId: step.id, statusAfter: quest.status });
    return {
        ok: true,
        quest,
        step,
        unlockedExpedition: quest.status === 'expedition_unlocked' ? quest.expeditionDest : null,
    };
}

// 结算跨区任务链（外部搜救归来胜利、失败撤退或超时过期）
export function applyQuestResolveOp(state, config, op = {}) {
    const quests = ensureQuestsState(state);
    const quest = quests.byId[op.questId];
    if (!quest || (quest.status !== 'active' && quest.status !== 'expedition_unlocked')) {
        return { ok: false, reason: 'quest-already-closed' };
    }
    const day = Number(state?.clock?.day) || 1;
    const outcome = op.outcome === 'grim' || op.outcome === 'expired' ? op.outcome : 'good';

    if (outcome === 'good') {
        quest.status = 'resolved_good';
        quest.resolvedDay = day;
        quest.igsClimaxPending = true;
        quest.resolutionNote = op.note || `搜救小队冲破险阻，顺利完成了「${quest.title}」，全员带回目标与关键情报。`;
        for (const [rawResId, amt] of Object.entries(quest.rewardResources || {})) {
            if (rawResId === 'morale') {
                state.camp.morale = Math.min(100, Math.max(0, readMorale(state.camp.morale) + Number(amt)));
            } else {
                const resId = resolveQuestResourceKey(state.camp, rawResId);
                if (state?.camp?.resources && Object.prototype.hasOwnProperty.call(state.camp.resources, resId)) {
                    applyResourceChange(state.camp, config, resId, Number(amt));
                }
            }
        }
        if (quest.recruitsSurvivor) {
            const existingNames = new Set(Object.values(state.survivors?.byId || {}).map((s) => s?.name).filter(Boolean));
            const rescueRoster = [
                { name: '沈明', gender: 'male', roleTitle: '旧防线信号员', bio: '熟稔短波电台与电路抢修的冷静话务员。', abilities: { str: 10, dex: 12, con: 11, int: 14, wis: 13, cha: 11 } },
                { name: '周宁', gender: 'female', roleTitle: '荒原斥候', bio: '擅长废墟潜行、辨识兽迹与外勤开路。', abilities: { str: 11, dex: 15, con: 12, int: 11, wis: 14, cha: 10 } },
                { name: '韩铁', gender: 'male', roleTitle: '拾荒木工', bio: '一手锯斧与焊枪活计利落，能扛重活。', abilities: { str: 15, dex: 11, con: 14, int: 10, wis: 11, cha: 9 } },
            ];
            const pick = rescueRoster.find((r) => !existingNames.has(r.name));
            if (pick) {
                const newId = `qresc_${quest.id.slice(-6)}`;
                const surv = ensureSurvivorRecord(state, newId, {
                    name: pick.name,
                    gender: pick.gender,
                    status: 'member',
                    roleTitle: pick.roleTitle,
                    bio: pick.bio,
                    favor: 36,
                    trust: 32,
                    abilities: pick.abilities,
                });
                surv.status = 'member';
                surv.recruitedDay = day;
                assignPersonalQuest(surv, state.startConfig?.seed || 'default');
                if (state.camp) state.camp.memberCount = Math.max(1, (Number(state.camp.memberCount) || 1) + 1);
                quest.resolutionNote = `${quest.resolutionNote} 获救的「${pick.name}」（${pick.roleTitle}）已正式加入避难所！`;
            }
        }
        // 联动威胁情报系统：带回关键外部线索！
        if (quest.threatClueOnResolve && state.threat?.active) {
            applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                channel: 'expedition',
                sourceName: quest.title,
                text: quest.threatClueOnResolve,
            });
        }
        appendChronicleEntry(state, {
            id: `chr_qc_${quest.id}`,
            kind: 'event',
            day,
            slotName: state?.clock?.slotName || '白天',
            title: `第${day}天·搜救告捷「${quest.title}」`,
            overview: quest.resolutionNote,
            details: quest.cluesLog.map((c) => `${c.markerLabel}：${c.text}`).join(' → '),
            impact: '搜救成功 · 营地士气提升',
            summary: `【第${day}天｜跨区搜救】${quest.title}圆满解决。`,
            tags: ['跨区调查', '搜救成功'],
            source: 'quest-chain',
        });
    } else {
        quest.status = outcome === 'expired' ? 'expired' : 'resolved_grim';
        quest.resolvedDay = day;
        quest.resolutionNote = op.note || (outcome === 'expired'
            ? `拖延过久，等再赶到外围时只剩凌乱血痕，「${quest.title}」错失了最佳时机。`
            : `搜救小队在外部高危区受挫折返，「${quest.title}」留下惨痛代价。`);
        for (const [rawResId, amt] of Object.entries(quest.penaltyResources || {})) {
            if (rawResId === 'morale') {
                state.camp.morale = Math.min(100, Math.max(0, readMorale(state.camp.morale) + Number(amt)));
            } else {
                const resId = resolveQuestResourceKey(state.camp, rawResId);
                if (state?.camp?.resources && Object.prototype.hasOwnProperty.call(state.camp.resources, resId)) {
                    applyResourceChange(state.camp, config, resId, Number(amt));
                }
            }
        }
        appendChronicleEntry(state, {
            id: `chr_qc_${quest.id}`,
            kind: 'event',
            day,
            slotName: state?.clock?.slotName || '白天',
            title: `第${day}天·搜救失利「${quest.title}」`,
            overview: quest.resolutionNote,
            details: quest.resolutionNote,
            impact: '搜救受挫 · 士气受创',
            summary: `【第${day}天｜跨区搜救】${quest.title}未能挽回。`,
            tags: ['跨区调查', '险情恶化'],
            source: 'quest-chain',
        });
    }

    quests.completed.push({
        id: quest.id,
        title: quest.title,
        status: quest.status,
        resolvedDay: day,
        resolutionNote: quest.resolutionNote,
    });
    quests.ops.push({ ...op, questId: quest.id, outcome });
    return { ok: true, quest };
}

// 检查过日时是否有超时未救出的任务链
export function settleExpiredQuests(state, config, currentDay) {
    const quests = ensureQuestsState(state);
    const expired = [];
    for (const q of Object.values(quests.byId)) {
        if (!q || (q.status !== 'active' && q.status !== 'expedition_unlocked')) continue;
        // 如果正在出征搜救该目标则宽限不判超时
        const activeExp = Object.values(state?.expeditions?.byId || {}).some(
            (e) => e && e.status === 'active' && e.destId === q.expeditionDest?.id,
        );
        if (activeExp) continue;
        if (Number(currentDay) > Number(q.deadlineDay)) {
            applyQuestResolveOp(state, config, { questId: q.id, outcome: 'expired' });
            expired.push(q);
        }
    }
    return expired;
}

// 供「探索」面板合并动态解锁的限时搜救外部目的地
export function listUnlockedQuestDestinations(state) {
    const quests = ensureQuestsState(state);
    const out = [];
    const curDay = Number(state?.clock?.day) || 1;
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || q.status !== 'expedition_unlocked' || !q.expeditionDest) continue;
        const remainDays = Math.max(0, (Number(q.deadlineDay) || curDay) - curDay);
        const completedSteps = (Array.isArray(q.steps) ? q.steps : [])
            .filter((s) => s && s.completed)
            .map((s) => String(s.discoveryText || '').trim())
            .filter(Boolean);
        out.push({
            ...q.expeditionDest,
            questId: q.id,
            questTitle: q.title,
            questKind: q.kind || 'missing_person',
            questShortLabel: q.shortLabel || '搜救',
            victimName: q.victimName || '',
            questSummary: q.summary || '',
            cluesLog: Array.isArray(q.cluesLog) && q.cluesLog.length ? q.cluesLog.slice() : completedSteps,
            remainDays,
            urgent: remainDays <= 1,
        });
    }
    return out;
}

// 当任意外出探险（带队或外派）返营时，自动匹配是否完成了某个搜救任务链！
export function tryResolveQuestByExpedition(state, config, exp, { victory = true } = {}) {
    if (!exp || !exp.destId) return null;
    const quests = ensureQuestsState(state);
    const match = Object.values(quests.byId).find(
        (q) => q && q.status === 'expedition_unlocked' && q.expeditionDest?.id === exp.destId,
    );
    if (!match) return null;
    const res = applyQuestResolveOp(state, config, {
        questId: match.id,
        outcome: victory ? 'good' : 'grim',
    });
    return res.ok ? res.quest : null;
}

// 获取指定分区当前应该在地面上显示的「可调查物证」光点列表（仅当前激活步，不提前剧透后续步！）
export function listZoneClueMarkers(state, zoneId) {
    const quests = ensureQuestsState(state);
    const markers = [];
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || q.status !== 'active') continue;
        const step = q.steps?.[q.currentStepIndex];
        // 物证、问话和出发前的搜救确认都经同一个分区标记提交 quest-step。
        if (!step || step.completed) continue;
        if (step.zoneId !== zoneId) continue;
        markers.push({
            questId: q.id,
            questTitle: q.title,
            shortLabel: q.shortLabel,
            stepId: step.id,
            stepIndex: q.currentStepIndex,
            totalSteps: q.steps.length,
            zoneId: step.zoneId,
            xPct: step.xPct,
            yPct: step.yPct,
            markerLabel: step.markerLabel,
            hint: step.hint,
        });
    }
    return markers;
}

// 获取当前激活中的跨区调查链（供 HUD 极简纸条与路标提示方向用）
export function listActiveQuests(state) {
    const quests = ensureQuestsState(state);
    const curDay = Number(state?.clock?.day) || 1;
    const out = [];
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || (q.status !== 'active' && q.status !== 'expedition_unlocked')) continue;
        const step = q.status === 'active' ? q.steps?.[q.currentStepIndex] : null;
        const doneCount = (q.steps || []).filter((s) => s.completed).length;
        out.push({
            ...q,
            doneCount,
            totalSteps: (q.steps || []).length,
            nextStep: step || null,
            targetZoneId: q.status === 'expedition_unlocked' ? 'wasteland_gate' : (step?.zoneId || 'kiln_yard'),
            remainDays: Math.max(0, (Number(q.deadlineDay) || curDay) - curDay),
        });
    }
    return out;
}
