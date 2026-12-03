// 双阶段沉浸式 IGS 事件闭环控制器（M1 核心，2026-12-03 助手架构）：
// 状态机：idle -> pregenerating -> opening-ready -> processing -> outcome-ready -> completed（异常可从 error 保留原文重试）
// 体验闭环：
// 1. 零层空闲时由主AI后台静默预生成完整的 IGS 事件开篇（含场景/立绘/对白/心里话 + 末页 2~3 个选项）；生成完之前地图不弹窗；
// 2. 生成就绪后主界面地图弹出事件标「◆ 标题 · 点击介入」→ 玩家点击 0 秒等待直接进 IGS 全屏沉浸体验；
// 3. IGS 翻至末页自动呈现结构化选项卡片 + 自由自定义输入框；
// 4. 玩家选定选项或发送自定义处置方案后，立即切回据点界面，地图主角锚定现场显示「▶ 主角正在处理：标题…」，后台由主AI生成结局；
// 5. 等待期间玩家靠加深后的据点经营（侦查/反制/抢修/排班）度过，事件受保护绝不被误过期或被 NPC 抢办；
// 6. 结局生成就绪后地图再次高亮弹出「★ 处理完毕 · 查看结果」→ 点击 0 秒等待进 IGS 读结局与结算回执，彻底消除割裂感！
// 严禁导入 visual / host / core。

import { parseBodySurvivalTags } from './turn-journal/replay.js';
import { getThreatHudView } from './threat-intel-engine.js';
import { evaluateThreatReadiness } from './tactical-check-engine.js';

const STORAGE_PREFIX = 'igs_surv_immersive_event_runner_v1:';
const EVENT_CHOICES_TAG_RE = /\[surv:event-choices\|([^\]]+)\]/i;

function cleanText(raw, maxLen = 160) {
    return String(raw == null ? '' : raw)
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

// 从主AI生成的完整 IGS 开篇正文中解析事件标题、气泡短标与 2~3 个结构化末页选项
export function parseImmersiveEventOpening(bodyText, { fallbackTitle = '营地突发事件', intelAdvantageTag = '' } = {}) {
    const raw = String(bodyText || '');
    const tagMatch = EVENT_CHOICES_TAG_RE.exec(raw);
    let title = fallbackTitle;
    let badgeLabel = fallbackTitle.slice(0, 8);
    const choices = [];

    if (tagMatch && tagMatch[1]) {
        const parts = tagMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 2) {
            // 格式：[surv:event-choices|事件标题|6字短标|选项1::说明|选项2::说明|选项3::说明]
            const looksLikeChoice = (s) => s.includes('::');
            let idx = 0;
            if (!looksLikeChoice(parts[0])) {
                title = parts[0].slice(0, 32) || fallbackTitle;
                idx = 1;
                if (parts[1] && !looksLikeChoice(parts[1])) {
                    badgeLabel = parts[1].slice(0, 10) || title.slice(0, 8);
                    idx = 2;
                } else {
                    badgeLabel = title.slice(0, 8);
                }
            }
            for (let i = idx; i < parts.length && choices.length < 4; i += 1) {
                const seg = parts[i];
                const [rawLabel, ...descRest] = seg.split('::');
                const label = cleanText(rawLabel, 36);
                if (!label) continue;
                const desc = cleanText(descRest.join('：'), 96);
                const isAdvantage = /情报|优势|反制|先手|识破/.test(`${label} ${desc}`);
                choices.push({
                    id: `imc_${choices.length + 1}`,
                    label,
                    desc,
                    intelAdvantage: isAdvantage,
                });
            }
        }
    }

    // 兜底：若主AI未严格输出 [surv:event-choices]，尝试抽取末尾编号行
    if (!choices.length) {
        const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
        const lines = stripped.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-8);
        for (const line of lines) {
            const m = /^(?:[1-4]|[A-D])[.、)\]]\s*(.+)$/.exec(line);
            if (!m) continue;
            const full = cleanText(m[1], 88);
            if (full.length < 3) continue;
            const [lbl, ...rest] = full.split(/[：:—-]/);
            choices.push({
                id: `imc_${choices.length + 1}`,
                label: (lbl || full).trim().slice(0, 32),
                desc: rest.join('：').trim().slice(0, 84),
                intelAdvantage: /情报|优势|反制/.test(full),
            });
            if (choices.length >= 3) break;
        }
    }

    // 最终安全兜底：保证末页始终有 2 个清晰可选方案 + 自由输入框
    if (!choices.length) {
        choices.push(
            { id: 'imc_1', label: '稳妥调解并排查隐情', desc: '先安抚现场情绪，顺带追问背后的异常线索。', intelAdvantage: Boolean(intelAdvantageTag) },
            { id: 'imc_2', label: '强硬拍板立刻收场', desc: '以营长威信压下事态，把精力留给据点防务。', intelAdvantage: false },
        );
    }

    if (!badgeLabel) badgeLabel = title.slice(0, 8);
    return { title, badgeLabel, choices };
}

// 从主AI生成的完整 IGS 结局正文中提取清晰可读的结算回执芯片
export function extractOutcomeSettlementLines(bodyText) {
    const tags = parseBodySurvivalTags(bodyText || '');
    const lines = [];
    for (const t of tags) {
        const p = t.parts || [];
        if (t.kind === 'res' && p[0]) {
            lines.push({ kind: 'res', text: `${p[0]} ${p[1] || ''}`.trim() });
        } else if (t.kind === 'favor' && p[0]) {
            lines.push({ kind: 'favor', text: `${p[0]} 好感 ${p[1] || ''}${p[2] ? `（${p[2]}）` : ''}`.trim() });
        } else if (t.kind === 'morale' && p[0]) {
            lines.push({ kind: 'morale', text: `营地士气 ${p[0]}` });
        } else if (t.kind === 'clue' && (p[1] || p[0])) {
            lines.push({ kind: 'clue', text: `情报线索：${(p[1] || p[0]).slice(0, 48)}` });
        } else if (t.kind === 'incident' && p[0]) {
            lines.push({ kind: 'incident', text: `触发营地危机：${p[0]}` });
        }
    }
    return lines;
}

// 构造阶段 0（主AI后台静默预生成完整 IGS 事件开篇；支持绑定营地地图具体特殊事件 linkedEvent）
export function buildImmersiveEventOpeningPrompt({ state, config = null, linkedEvent = null } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const members = Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
    const npcList = members.map((s) => `${s.name}（${s.roleTitle || '成员'}，好感${s.dims?.好感 ?? 0}${s.injury > 0 ? `，伤势${s.injury}` : ''}）`).join('、');
    const threatHud = getThreatHudView(state);
    const activeThreat = state?.threat?.active;
    const clueHook = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `【暗藏威胁伏笔（切勿直接剧透真名，仅作为环境异象或人物只言片语自然埋入事件中）】异象：${activeThreat.omen}；潜在可挖线索：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}`
        : '';
    const advantageHint = threatHud && threatHud.intelStage >= 2
        ? `【情报/布防优势】营地已掌握威胁线索「${threatHud.displayTitle}」且已部署 ${threatHud.matchedCount} 项反制工事，可在选项中设计 1 个体现【情报/备战优势】的高收益选项。`
        : '';
    const damaged = Object.values(camp.lots || {})
        .filter((l) => {
            if (!l || !l.building) return false;
            const dur = Number.isFinite(Number(l.durability)) ? Number(l.durability) : 100;
            return dur < 75;
        })
        .map((l) => `${l.label}(耐久${Number.isFinite(Number(l.durability)) ? Math.round(Number(l.durability)) : 100}%)`);
    const linkedBlock = linkedEvent
        ? [
            `【指定展开的营地事件（务必围绕此事写开篇）】`,
            `事件标题：${linkedEvent.title || linkedEvent.badgeLabel || '营地事件'}`,
            linkedEvent.npcName ? `主要牵涉同伴：${linkedEvent.npcName}` : '',
            linkedEvent.summary ? `事由概要：${linkedEvent.summary}` : '',
            linkedEvent.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
            linkedEvent.memoryHook ? `关联前文伏笔：${linkedEvent.memoryHook}` : '',
        ].filter(Boolean).join('\n')
        : '';

    return [
        `[营地沉浸事件·开篇预生成｜第${day}天·${slotName}｜据点「${camp.name || '避难所'}」]`,
        `当前士气 ${camp.morale ?? 60}/100，在营人员：${npcList || '暂无其他同伴'}。`,
        damaged.length ? `受损设施：${damaged.join('、')}。` : '',
        linkedBlock,
        clueHook,
        advantageHint,
        '【演出硬性要求】',
        '1. 这是一场即将弹在据点地图上的完整沉浸式事件开篇：请直接用标准 IGS 舞台标签创作（[igs-scene:场景|时间|天气]、[igs-char:角色全名|表情|对白]、[igs-thought:主角|表情|心里话] 与生动细腻的环境/冲突描写），把矛盾冲突推到需要营长立刻决断的悬念高潮处停下——**本轮绝不要替营长做决定，也不要提前写出结局！**',
        '2. 严禁虚构不在名单中的营地成员。',
        '3. 务必在正文最末尾另起一行输出严格格式化的选择标签（2~3个有真实代价与取舍的选项）：',
        `[surv:event-choices|${linkedEvent?.title ? String(linkedEvent.title).slice(0, 18) : '12字内事件标题'}|${linkedEvent?.badgeLabel ? String(linkedEvent.badgeLabel).slice(0, 8) : '6字内地图标'}|选项1标题::选项1简短说明与风险|选项2标题::选项2简短说明与风险|选项3标题::选项3简短说明与风险]`,
    ].filter(Boolean).join('\n');
}

// 构造阶段 3（玩家在 IGS 末页选定方案或自由输入后，主AI后台生成完整结局）提示词
export function buildImmersiveEventOutcomePrompt({ event, action, state } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const activeThreat = state?.threat?.active;
    const readiness = activeThreat ? evaluateThreatReadiness(activeThreat, camp) : null;
    const actionLine = action?.kind === 'custom'
        ? `营长没有采用预设选项，而是亲自采取了自定义方案：「${action.text}」`
        : `营长做出了决断：「${action?.label || action?.text || '介入处置'}」${action?.desc ? `（${action.desc}）` : ''}`;

    const cluePrompt = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `若营长的追问/调查合情合理地摸清了迫近危机的蛛丝马迹（参考线索：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}），请在文末附加 [surv:clue|igs-event|25字内精炼线索结论|${event?.npcName || '现场调查'}]。`
        : '';
    const resolveTagPrompt = event?.linkedEventId
        ? `并在文末附带 [surv:event-resolve|${event.linkedEventId}|简短结果] 以结案当前地图事件。`
        : '';

    return [
        `[营地沉浸事件·结局结算｜「${event?.title || '营地事件'}」｜第${day}天·${slotName}]`,
        actionLine,
        readiness ? `当前据点备战态势参考：${readiness.label}（${readiness.summary}）。若玩家方案善用了已有布防或情报应给予明显优势回报；若盲目硬干则承担真实代价。` : '',
        cluePrompt,
        '【演出硬性要求】',
        '1. 请承接上一轮事件开篇，直接用标准 IGS 舞台标签（[igs-scene:]、[igs-char:]、[igs-thought:]）写出主角介入处理的全过程、人物当场反应与尘埃落定的完整结局。',
        `2. 根据处置好坏，在文末合理输出合法数值结算标签（如 [surv:res|资源|+N/-N]、[surv:favor|姓名|微涨/上升/微降|原因]、[surv:morale|+N/-N|原因]、[surv:chronicle|标题|简明经过]），不要再输出 [surv:event-choices]。${resolveTagPrompt}`,
    ].filter(Boolean).join('\n');
}

// 持久化双阶段沉浸式事件状态机
export function createCampEventRunner({
    storage = globalThis?.localStorage || null,
    getScopeKey = () => 'default',
} = {}) {
    let loadedScope = null;
    let current = null;
    let readyByEventId = {}; // linkedEventId -> pre-generated opening record（支持地图多个事件各自提前就绪、点一下 0ms 秒进 IGS）
    const listeners = new Set();

    function resolveScope() {
        try { return String(getScopeKey() || 'default').trim() || 'default'; }
        catch { return 'default'; }
    }

    function notify() {
        const snap = getState();
        for (const fn of [...listeners]) {
            try { fn(snap); } catch { /* ignore */ }
        }
    }

    function persist(scopeKey) {
        if (!storage || typeof storage.setItem !== 'function' || !scopeKey) return;
        try {
            const hasReady = Object.keys(readyByEventId || {}).length > 0;
            if (!current && !hasReady) {
                storage.removeItem(`${STORAGE_PREFIX}${scopeKey}`);
            } else {
                storage.setItem(`${STORAGE_PREFIX}${scopeKey}`, JSON.stringify({
                    v: 2,
                    event: current,
                    readyByEventId,
                }));
            }
        } catch { /* ignore */ }
    }

    function ensureLoaded() {
        const scopeKey = resolveScope();
        if (scopeKey === loadedScope) return scopeKey;
        loadedScope = scopeKey;
        current = null;
        readyByEventId = {};
        if (!storage || typeof storage.getItem !== 'function') return scopeKey;
        try {
            const raw = storage.getItem(`${STORAGE_PREFIX}${scopeKey}`);
            if (!raw) return scopeKey;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.readyByEventId && typeof parsed.readyByEventId === 'object') {
                const cleaned = {};
                for (const [k, rec] of Object.entries(parsed.readyByEventId)) {
                    const isCommittedReady = Number.isInteger(rec?.openingOrdinal);
                    const isStagedReady = Boolean(rec?.staged && typeof rec?.openingBody === 'string' && rec.openingBody.trim());
                    if (rec && rec.phase === 'opening-ready' && (isCommittedReady || isStagedReady)) {
                        cleaned[k] = { ...rec };
                    }
                }
                readyByEventId = cleaned;
            }
            if (parsed && parsed.event && typeof parsed.event === 'object') {
                current = { ...parsed.event };
                // 页面刷新后若曾中断在 pregenerating，重置为空闲；若中断在 processing，标为 error 保留原文供一键重试！
                if (current.phase === 'pregenerating') {
                    current = null;
                } else if (current.phase === 'processing') {
                    current.phase = 'error';
                    current.retryStage = 'outcome';
                    current.lastError = '页面刷新中断了上次结算请求，点击即可用原方案重试。';
                }
            }
        } catch {
            current = null;
            readyByEventId = {};
        }
        return scopeKey;
    }

    function getState() {
        ensureLoaded();
        return current ? structuredClone(current) : null;
    }

    function getEventState(linkedEventId) {
        ensureLoaded();
        const key = String(linkedEventId || '').trim();
        if (!key) return null;
        if (current && current.linkedEventId === key) return structuredClone(current);
        if (readyByEventId[key]) return structuredClone(readyByEventId[key]);
        return null;
    }

    function isOpeningReady(linkedEventId) {
        const rec = getEventState(linkedEventId);
        if (!rec || rec.phase !== 'opening-ready') return false;
        return Number.isInteger(rec.openingOrdinal)
            || Boolean(rec.staged && typeof rec.openingBody === 'string' && rec.openingBody.trim());
    }

    function isProtagonistBusy() {
        ensureLoaded();
        return Boolean(current && current.phase === 'processing');
    }

    function beginPregenerate({ eventId, linkedEventId = null, stageOnly = false, day = 1, title = '', badgeLabel = '', xPct = 49.5, yPct = 44.0, anchorId = 'lot-core', npcName = '' } = {}) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEventId ? String(linkedEventId).trim() : null;
        const rec = {
            eventId: String(eventId || (linkKey ? `imev_${linkKey}` : `imev_d${day}_${Date.now().toString(36).slice(-4)}`)),
            linkedEventId: linkKey,
            stageOnly: Boolean(stageOnly),
            staged: false,
            phase: 'pregenerating',
            day: Number(day) || 1,
            title: title || '正在酝酿营地事件',
            badgeLabel: badgeLabel || (title ? String(title).slice(0, 8) : '事件酝酿'),
            anchorType: npcName ? 'npc' : 'lot',
            anchorId: anchorId || 'lot-core',
            npcName: npcName || '',
            xPct: Number.isFinite(Number(xPct)) ? Number(xPct) : 49.5,
            yPct: Number.isFinite(Number(yPct)) ? Number(yPct) : 44.0,
            openingTurnId: null,
            openingOrdinal: null,
            openingInput: '',
            openingBody: '',
            expectedSessionId: null,
            expectedBranchId: null,
            choices: [],
            chosenAction: null,
            outcomeTurnId: null,
            outcomeOrdinal: null,
            settlementLines: [],
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        if (linkKey) {
            readyByEventId[linkKey] = rec;
            if (!stageOnly && !current) current = rec;
        } else {
            current = rec;
        }
        persist(scopeKey);
        notify();
        return structuredClone(rec);
    }

    function markOpeningReady({
        eventId,
        linkedEventId = null,
        turnId = null,
        ordinal = null,
        openingInput = '',
        openingBody = '',
        staged = false,
        expectedSessionId = null,
        expectedBranchId = null,
        bodyText = '',
        intelAdvantageTag = '',
    } = {}) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEventId ? String(linkedEventId).trim() : (current?.linkedEventId || null);
        const base = (linkKey && readyByEventId[linkKey]) || (current && (!eventId || current.eventId === eventId) ? current : null);
        if (!base) return null;
        const effectiveBody = String(bodyText || openingBody || '');
        const parsed = parseImmersiveEventOpening(effectiveBody, {
            fallbackTitle: base.title === '正在酝酿营地事件' ? '营地突发事件' : base.title,
            intelAdvantageTag,
        });
        const isStaged = Boolean(staged && !Number.isInteger(ordinal) && effectiveBody.trim());
        const ready = {
            ...base,
            phase: 'opening-ready',
            staged: isStaged,
            title: base.linkedEventId && base.title && base.title !== '正在酝酿营地事件' ? base.title : parsed.title,
            badgeLabel: base.linkedEventId && base.badgeLabel && base.badgeLabel !== '事件酝酿' ? base.badgeLabel : parsed.badgeLabel,
            choices: parsed.choices,
            openingTurnId: turnId || null,
            openingOrdinal: Number.isInteger(ordinal) ? ordinal : null,
            openingInput: openingInput ? String(openingInput) : (base.openingInput || ''),
            openingBody: isStaged ? effectiveBody : '',
            expectedSessionId: expectedSessionId || base.expectedSessionId || null,
            expectedBranchId: expectedBranchId || base.expectedBranchId || null,
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        if (linkKey) {
            readyByEventId[linkKey] = ready;
            // 仅非静默缓冲的当前事件才挂到 current，避免未来池事件或重复气泡提前占位
            if (!isStaged && !base.stageOnly && (!current || current.eventId === ready.eventId || current.linkedEventId === linkKey)) {
                current = ready;
            }
        } else {
            current = ready;
        }
        persist(scopeKey);
        notify();
        return structuredClone(ready);
    }

    function markOpeningCommitted({ eventId, linkedEventId = null, turnId, ordinal } = {}) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEventId ? String(linkedEventId).trim() : (current?.linkedEventId || null);
        const base = (linkKey && readyByEventId[linkKey]) || (current && (!eventId || current.eventId === eventId) ? current : null);
        if (!base) return null;
        const committed = {
            ...base,
            staged: false,
            stageOnly: false,
            openingTurnId: turnId || base.openingTurnId || null,
            openingOrdinal: Number.isInteger(ordinal) ? ordinal : base.openingOrdinal,
            openingBody: '',
            updatedAt: Date.now(),
        };
        if (linkKey) readyByEventId[linkKey] = committed;
        current = committed;
        persist(scopeKey);
        notify();
        return structuredClone(committed);
    }

    function markPregenerateFailed(linkedEventId = null) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEventId ? String(linkedEventId).trim() : null;
        if (linkKey && readyByEventId[linkKey]?.phase === 'pregenerating') {
            delete readyByEventId[linkKey];
        }
        if (current && current.phase === 'pregenerating' && (!linkKey || current.linkedEventId === linkKey)) {
            current = null;
        }
        persist(scopeKey);
        notify();
    }

    function activateLinkedEvent(linkedEventId) {
        const scopeKey = ensureLoaded();
        const key = String(linkedEventId || '').trim();
        if (!key || !readyByEventId[key]) return null;
        current = structuredClone(readyByEventId[key]);
        persist(scopeKey);
        notify();
        return getState();
    }

    function clearLinkedEvent(linkedEventId) {
        const scopeKey = ensureLoaded();
        const key = String(linkedEventId || '').trim();
        if (!key) return;
        let changed = false;
        if (readyByEventId[key]) {
            delete readyByEventId[key];
            changed = true;
        }
        if (current && current.linkedEventId === key && current.phase !== 'processing') {
            current = null;
            changed = true;
        }
        if (changed) {
            persist(scopeKey);
            notify();
        }
    }

    function beginProcessingOutcome({ eventId, action } = {}) {
        const scopeKey = ensureLoaded();
        if (!current || (eventId && current.eventId !== eventId)) return null;
        current = {
            ...current,
            phase: 'processing',
            chosenAction: {
                kind: action?.kind === 'custom' ? 'custom' : 'choice',
                choiceId: action?.choiceId || '',
                label: String(action?.label || action?.text || '亲自处置').trim().slice(0, 48),
                desc: String(action?.desc || '').trim().slice(0, 120),
                text: String(action?.text || action?.label || '').trim().slice(0, 320),
            },
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        persist(scopeKey);
        notify();
        return getState();
    }

    function markOutcomeReady({ eventId, turnId, ordinal, bodyText } = {}) {
        const scopeKey = ensureLoaded();
        if (!current || (eventId && current.eventId !== eventId)) return null;
        const settlementLines = extractOutcomeSettlementLines(bodyText);
        current = {
            ...current,
            phase: 'outcome-ready',
            outcomeTurnId: turnId || null,
            outcomeOrdinal: Number.isInteger(ordinal) ? ordinal : null,
            settlementLines,
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        persist(scopeKey);
        notify();
        return getState();
    }

    function markOutcomeError({ eventId, error = '主AI处理中断' } = {}) {
        const scopeKey = ensureLoaded();
        if (!current || (eventId && current.eventId !== eventId)) return null;
        current = {
            ...current,
            phase: 'error',
            retryStage: 'outcome',
            lastError: String(error || '主AI处理中断').slice(0, 160),
            updatedAt: Date.now(),
        };
        persist(scopeKey);
        notify();
        return getState();
    }

    function completeEvent(eventId = null) {
        const scopeKey = ensureLoaded();
        if (!current || (eventId && current.eventId !== eventId)) return null;
        const done = { ...current, phase: 'completed', updatedAt: Date.now() };
        if (current.linkedEventId && readyByEventId[current.linkedEventId]) {
            delete readyByEventId[current.linkedEventId];
        }
        current = null;
        persist(scopeKey);
        notify();
        return done;
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    return {
        getState,
        getEventState,
        isOpeningReady,
        isProtagonistBusy,
        beginPregenerate,
        markOpeningReady,
        markOpeningCommitted,
        markPregenerateFailed,
        activateLinkedEvent,
        clearLinkedEvent,
        beginProcessingOutcome,
        markOutcomeReady,
        markOutcomeError,
        completeEvent,
        subscribe,
    };
}
