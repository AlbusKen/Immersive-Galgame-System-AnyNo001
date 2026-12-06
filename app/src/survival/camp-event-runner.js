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

const RES_CN_TO_KEY = Object.freeze({
    木材: 'wood',
    木料: 'wood',
    木头: 'wood',
    木: 'wood',
    口粮: 'food',
    干粮: 'food',
    粮食: 'food',
    食物: 'food',
    粮: 'food',
    净水: 'water',
    清水: 'water',
    饮水: 'water',
    水: 'water',
    废铁: 'scrap',
    零件: 'scrap',
    铁料: 'scrap',
    铁: 'scrap',
    药品: 'medicine',
    药物: 'medicine',
    药片: 'medicine',
    药: 'medicine',
    电力: 'power',
    电: 'power',
});

const CN_NUM_MAP = Object.freeze({
    一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
});

function clampPresetNum(val, min, max) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.max(min, Math.min(max, Math.round(n)));
}

// 解析预选项附带的简短结算摘要（如「废铁-3,士气+3,威胁-3」）或从文案中保守提取确定性数值变动
export function parsePresetEffectsSpec(rawSpec = '', { allowFreeTextInfer = false, campResources = null } = {}) {
    const text = String(rawSpec || '').trim();
    const cost = {};
    const resources = {};
    let morale = 0;
    let favorDelta = 0;
    let raidWeaken = 0;

    if (!text) return { cost, effects: {} };

    // 1. 显式数值对：口粮-2 / 废铁+3 / 士气+4 / 好感+5 / 威胁-3 / 耗废铁3
    const explicitResRe = /(木材|木料|木头|口粮|干粮|粮食|食物|净水|清水|饮水|废铁|零件|铁料|药品|药物|电力)\s*([+-＋－])\s*(\d+)/g;
    let m;
    while ((m = explicitResRe.exec(text)) !== null) {
        const key = RES_CN_TO_KEY[m[1]];
        const sign = (m[2] === '-' || m[2] === '－') ? -1 : 1;
        const amt = clampPresetNum(m[3], 0, 6);
        if (key && amt > 0) {
            resources[key] = clampPresetNum((resources[key] || 0) + sign * amt, -5, 6);
        }
    }
    const spendRe = /(?:消耗|耗去|耗|付出|交出|拿走|递出)\s*(木材|木料|口粮|干粮|净水|废铁|零件|药品|电力)\s*[×xX*]?\s*(\d+)/g;
    while ((m = spendRe.exec(text)) !== null) {
        const key = RES_CN_TO_KEY[m[1]];
        const amt = clampPresetNum(m[2], 0, 5);
        if (key && amt > 0 && resources[key] == null) {
            resources[key] = -amt;
        }
    }
    const moraleRe = /士气\s*([+-＋－])\s*(\d+)/g;
    while ((m = moraleRe.exec(text)) !== null) {
        const sign = (m[1] === '-' || m[1] === '－') ? -1 : 1;
        morale = clampPresetNum(morale + sign * Number(m[2]), -5, 6);
    }
    const favorRe = /(?:好感|信任)\s*([+-＋－])\s*(\d+)/g;
    while ((m = favorRe.exec(text)) !== null) {
        const sign = (m[1] === '-' || m[1] === '－') ? -1 : 1;
        favorDelta = clampPresetNum(favorDelta + sign * Number(m[2]), -8, 10);
    }
    const raidRe = /(?:袭击威胁|来袭威胁|威胁)\s*[-－]\s*(\d+)/g;
    while ((m = raidRe.exec(text)) !== null) {
        raidWeaken = clampPresetNum(raidWeaken + Number(m[1]), 0, 6);
    }

    // 2. 兼容旧缓存无显式 +/- 时的中文量词（如「两根口粮一罐水」「拿药换命」）
    if (allowFreeTextInfer) {
        const cnQtyRe = /([一两二三四五六\d])\s*(?:根|份|袋|罐|桶|瓶|盒|颗|块|把)?\s*(口粮|干粮|净水|清水|废铁|零件|木材|药品|药)/g;
        while ((m = cnQtyRe.exec(text)) !== null) {
            const rawNum = CN_NUM_MAP[m[1]] || Number(m[1]) || 0;
            const key = RES_CN_TO_KEY[m[2]];
            const amt = clampPresetNum(rawNum, 0, 4);
            if (key && amt > 0 && resources[key] == null) {
                const isGive = /(?:换|交出|拿|给|耗|付|抵|递)/.test(text);
                if (isGive) resources[key] = -amt;
            }
        }
        if (/(?:拿药|交出药品|分出药品)/.test(text) && resources.medicine == null) {
            resources.medicine = -1;
        }
        if (morale === 0) {
            if (/(?:先手|优势|反制|震慑|钉住|稳住|振奋|士气回升)/.test(text)) morale = 2;
            else if (/(?:换他们走|喘息|妥协|暂退|吃亏)/.test(text)) morale = -1;
        }
        if (raidWeaken === 0 && /(?:先手|优势|反制|削弱|观察位|踩点|伏击)/.test(text)) {
            raidWeaken = 3;
        }
    }

    // 保守钳制负消耗：若传入当前库存，绝不因自由文案推断导致扣成负数或拒收阻塞
    if (campResources && typeof campResources === 'object') {
        for (const [k, delta] of Object.entries(resources)) {
            if (delta < 0) {
                const have = Math.max(0, Math.floor(Number(campResources[k] ?? (k === 'medicine' ? campResources.meds : 0)) || 0));
                if (have <= 0) delete resources[k];
                else resources[k] = -Math.min(have, Math.abs(delta));
            }
        }
    }

    const effects = {};
    if (Object.keys(resources).length) effects.resources = resources;
    if (morale !== 0) effects.morale = morale;
    if (favorDelta !== 0) effects.favorDelta = favorDelta;
    if (raidWeaken > 0) effects.raidWeaken = raidWeaken;
    return { cost, effects };
}

function normalizeChoiceMatchText(raw) {
    return String(raw || '').replace(/[\s·：:，,。！？!?"'“”‘’()（）[\]【】]/g, '').toLowerCase();
}

function matchLinkedChoice(parsedLabel, linkedChoices, idx) {
    if (!Array.isArray(linkedChoices) || !linkedChoices.length) return null;
    const norm = normalizeChoiceMatchText(parsedLabel);
    if (norm) {
        const exact = linkedChoices.find((c) => normalizeChoiceMatchText(c?.label) === norm);
        if (exact) return exact;
        const partial = linkedChoices.find((c) => {
            const cn = normalizeChoiceMatchText(c?.label);
            return cn && (cn.includes(norm) || norm.includes(cn));
        });
        if (partial) return partial;
    }
    return null;
}

// 从主AI生成的完整 IGS 开篇正文中解析事件标题、气泡短标与 2~3 个结构化末页预选项（含预制结果）
export function parseImmersiveEventOpening(bodyText, { fallbackTitle = '营地突发事件', intelAdvantageTag = '', linkedChoices = null } = {}) {
    const raw = String(bodyText || '');
    const tagMatch = EVENT_CHOICES_TAG_RE.exec(raw);
    let title = fallbackTitle;
    let badgeLabel = fallbackTitle.slice(0, 8);
    const choices = [];

    if (tagMatch && tagMatch[1]) {
        const parts = tagMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 2) {
            // 格式：[surv:event-choices|事件标题|6字短标|选项1::说明::预制结果文案::结算摘要|...]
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
                const segParts = seg.split('::');
                const label = cleanText(segParts[0], 40);
                if (!label) continue;
                const desc = cleanText(segParts[1] || '', 160);
                const rawPresetOutcome = cleanText(segParts[2] || '', 260)
                    .replace(/[（(][^）)]*[+\-＋－]\d+[^）)]*[）)]\s*$/g, '')
                    .trim();
                const presetEffectsSpec = cleanText(segParts[3] || '', 120);
                const matchedLinked = matchLinkedChoice(label, linkedChoices, choices.length);
                const parsedEff = presetEffectsSpec ? parsePresetEffectsSpec(presetEffectsSpec) : null;
                const isAdvantage = /情报|优势|反制|先手|识破/.test(`${label} ${desc}`);
                choices.push({
                    id: matchedLinked?.id || `imc_${choices.length + 1}`,
                    linkedChoiceId: matchedLinked?.id || null,
                    label,
                    desc: desc || cleanText(matchedLinked?.desc || '', 160),
                    presetOutcome: rawPresetOutcome || cleanText(matchedLinked?.outcomeText || '', 260),
                    presetEffectsSpec,
                    ...(matchedLinked?.cost && Object.keys(matchedLinked.cost).length ? { cost: { ...matchedLinked.cost } } : {}),
                    ...(matchedLinked?.effects && Object.keys(matchedLinked.effects).length
                        ? { effects: structuredClone(matchedLinked.effects) }
                        : (parsedEff && Object.keys(parsedEff.effects || {}).length ? { effects: parsedEff.effects } : {})),
                    ...(matchedLinked?.check ? { check: structuredClone(matchedLinked.check) } : {}),
                    intelAdvantage: isAdvantage,
                });
            }
        }
    }

    // 兜底：若主AI未严格输出 [surv:event-choices]，优先继承 linkedChoices，其次尝试抽取末尾编号行
    if (!choices.length && Array.isArray(linkedChoices) && linkedChoices.length) {
        for (let i = 0; i < linkedChoices.length && choices.length < 4; i += 1) {
            const lc = linkedChoices[i];
            if (!lc || !lc.label) continue;
            choices.push({
                id: lc.id || `imc_${i + 1}`,
                linkedChoiceId: lc.id || null,
                label: cleanText(lc.label, 40),
                desc: cleanText(lc.desc || '', 160),
                presetOutcome: cleanText(lc.outcomeText || '', 260),
                presetEffectsSpec: '',
                ...(lc.cost && Object.keys(lc.cost).length ? { cost: { ...lc.cost } } : {}),
                ...(lc.effects && Object.keys(lc.effects).length ? { effects: structuredClone(lc.effects) } : {}),
                ...(lc.check ? { check: structuredClone(lc.check) } : {}),
                intelAdvantage: Boolean(lc.check?.grantsThreatClue),
            });
        }
    }

    if (!choices.length) {
        const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
        const lines = stripped.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-8);
        for (const line of lines) {
            const m = /^(?:[1-4]|[A-D])[.、)\]]\s*(.+)$/.exec(line);
            if (!m) continue;
            const full = cleanText(m[1], 120);
            if (full.length < 3) continue;
            const [lbl, ...rest] = full.split(/[：:—-]/);
            choices.push({
                id: `imc_${choices.length + 1}`,
                linkedChoiceId: null,
                label: (lbl || full).trim().slice(0, 40),
                desc: rest.join('：').trim().slice(0, 140),
                presetOutcome: '',
                presetEffectsSpec: '',
                intelAdvantage: /情报|优势|反制/.test(full),
            });
            if (choices.length >= 3) break;
        }
    }

    // 最终安全兜底：保证末页始终有 2 个清晰可选方案（带预制结果）+ 自由输入框
    if (!choices.length) {
        choices.push(
            {
                id: 'imc_1',
                linkedChoiceId: null,
                label: '稳妥调解并排查隐情',
                desc: '先安抚现场情绪，顺带追问背后的异常线索。',
                presetOutcome: '你先稳住现场众人的情绪，按部就班查清了事情原委。风波平息后，营地秩序迅速恢复如常。',
                presetEffectsSpec: '士气+2',
                effects: { morale: 2 },
                intelAdvantage: Boolean(intelAdvantageTag),
            },
            {
                id: 'imc_2',
                linkedChoiceId: null,
                label: '强硬拍板立刻收场',
                desc: '以营长威信压下事态，把精力留给据点防务。',
                presetOutcome: '你当机立断拍板收场，以营长威信迅速止住了争执，众人很快重新回到各自岗位。',
                presetEffectsSpec: '士气+1',
                effects: { morale: 1 },
                intelAdvantage: false,
            },
        );
    }

    if (!badgeLabel) badgeLabel = title.slice(0, 8);
    return { title, badgeLabel, choices };
}

// 为任意预选项（含新版预制文案与旧缓存选项）构造确定性的即时结算载荷，绝不触发慢速 AI 重跑
export function resolvePresetChoicePayload({ event = null, action = null, linkedEvent = null, campResources = null } = {}) {
    const label = cleanText(action?.label || action?.text || '立即处置', 48) || '立即处置';
    const desc = cleanText(action?.desc || '', 160);
    const linkedChoices = Array.isArray(linkedEvent?.choices) ? linkedEvent.choices : [];
    const directLinked = (action?.linkedChoiceId && linkedChoices.find((c) => c && c.id === action.linkedChoiceId))
        || (action?.choiceId && linkedChoices.find((c) => c && c.id === action.choiceId))
        || matchLinkedChoice(label, linkedChoices, Number(action?.choiceIdx) || 0);

    const explicitPresetOutcome = cleanText(action?.presetOutcome || '', 280);
    const linkedOutcome = cleanText(directLinked?.outcomeText || '', 280);

    // 若精准匹配到营地事件既有选项，直接复用其确定性 cost/effects/check，并优先使用更贴合现场的预制结果文案
    if (directLinked) {
        const outcomeText = explicitPresetOutcome
            || linkedOutcome
            || `你拍板采取「${label}」，现场迅速按你的部署落定。${desc ? desc.replace(/。$/, '') + '。' : ''}`;
        return {
            matchedLinkedChoiceId: directLinked.id,
            choiceId: directLinked.id,
            label: directLinked.label || label,
            desc: desc || directLinked.desc || '',
            outcomeText,
            outcomeTextOverride: explicitPresetOutcome || '',
            presetChoice: null,
            effects: directLinked.effects || {},
            cost: directLinked.cost || {},
            intelAdvantage: Boolean(action?.intelAdvantage),
        };
    }

    // 否则（AI 额外给出的情报优势选项 / 旧缓存预生选项 / 独立沉浸事件）：使用预制文案 + 保守确定性结算
    const parsed = action?.effects && Object.keys(action.effects).length
        ? { cost: action.cost && typeof action.cost === 'object' ? { ...action.cost } : {}, effects: structuredClone(action.effects) }
        : parsePresetEffectsSpec(
            action?.presetEffectsSpec || `${label} ${desc}`,
            { allowFreeTextInfer: true, campResources },
        );
    const hasAnyEffect = Boolean(
        Object.keys(parsed.effects?.resources || {}).length
        || Number(parsed.effects?.morale)
        || Number(parsed.effects?.favorDelta)
        || Number(parsed.effects?.raidWeaken),
    );
    if (!hasAnyEffect) {
        parsed.effects = { ...(parsed.effects || {}), morale: action?.intelAdvantage ? 3 : 1 };
        if (action?.intelAdvantage) parsed.effects.raidWeaken = 3;
    }

    const evTitle = cleanText(event?.title || linkedEvent?.title || '营地事件', 40);
    const fallbackNarrative = action?.intelAdvantage
        ? `你借已掌握的情报占得先手，果断执行「${label}」。对手措手不及、仓促退去，营地守住了主动权。`
        : (desc
            ? `面对「${evTitle}」，你当机立断采取「${label}」。${desc.replace(/[。！!？?]+$/, '')}，现场很快按此落定。`
            : `面对「${evTitle}」，你当机立断采取「${label}」，迅速稳住了现场局势。`);
    const outcomeText = explicitPresetOutcome || fallbackNarrative;
    const inlineId = cleanText(action?.choiceId || `preset_${Date.now().toString(36).slice(-4)}`, 48).replace(/[^a-zA-Z0-9_-]/g, '') || 'preset_1';

    return {
        matchedLinkedChoiceId: null,
        choiceId: inlineId,
        label,
        desc,
        outcomeText,
        outcomeTextOverride: '',
        presetChoice: {
            id: inlineId,
            label,
            desc,
            outcomeText,
            cost: parsed.cost || {},
            effects: parsed.effects || {},
        },
        effects: parsed.effects || {},
        cost: parsed.cost || {},
        intelAdvantage: Boolean(action?.intelAdvantage),
    };
}

// 从主AI生成的完整 IGS 结局正文中抽取干净可读的弹窗叙事摘要（剥离思考与舞台标签，保留对白与关键动作）
export function extractOutcomeNarrativeExcerpt(bodyText, maxLen = 340) {
    const raw = String(bodyText || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/\[igs-scene:[^\]]*\]/gi, '')
        .replace(/\[igs-fx:[^\]]*\]/gi, '')
        .replace(/\[igs-bg:[^\]]*\]/gi, '')
        .replace(/\[igs-bgm:[^\]]*\]/gi, '')
        .replace(/\[igs-char:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '$1：「$2」')
        .replace(/\[igs-thought:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '（$2）')
        .replace(/\[igs-[^\]]+\]/gi, '')
        .replace(/\[surv:[^\]]+\]/gi, '')
        .replace(/<[^>]+>/g, '');

    const paragraphs = raw
        .split(/\r?\n+/)
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter((line) => line.length >= 2);
    if (!paragraphs.length) return '现场事态已按你的方案处理完毕，营地重新恢复运转。';

    let out = '';
    for (const p of paragraphs) {
        const candidate = out ? `${out}\n${p}` : p;
        if (candidate.length <= maxLen) {
            out = candidate;
            continue;
        }
        if (!out) {
            const cut = p.slice(0, maxLen);
            const stopIdx = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'), cut.lastIndexOf('」'));
            out = stopIdx >= Math.floor(maxLen * 0.55) ? cut.slice(0, stopIdx + 1) : `${cut.trim()}…`;
        } else {
            out = `${out}…`;
        }
        break;
    }
    return out;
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
    const linkedChoices = Array.isArray(linkedEvent?.choices) ? linkedEvent.choices : [];
    const linkedChoicesLines = linkedChoices.length
        ? [
            '【本事件既有预选项（开篇请自然铺垫到这些抉择，文末 [surv:event-choices] 优先沿用这些预选项并补写生动预制结果文案）】',
            ...linkedChoices.map((c, idx) => `- 预选项${idx + 1}：${c.label}${c.desc ? `（${c.desc}）` : ''}`),
        ].join('\n')
        : '';
    const linkedBlock = linkedEvent
        ? [
            `【指定展开的营地事件（务必围绕此事写开篇）】`,
            `事件标题：${linkedEvent.title || linkedEvent.badgeLabel || '营地事件'}`,
            linkedEvent.npcName ? `主要牵涉同伴：${linkedEvent.npcName}` : '',
            linkedEvent.summary ? `事由概要：${linkedEvent.summary}` : '',
            linkedEvent.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
            linkedEvent.memoryHook ? `关联前文伏笔：${linkedEvent.memoryHook}` : '',
            linkedChoicesLines,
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
        '3. 务必在正文最末尾另起一行输出严格格式化的选择标签（2~3个预选项，**每一项都必须附带选择后即时弹窗展示的 50~100 字生动预制结果文案与简短数值变动**，使用 `::` 分隔）：',
        `[surv:event-choices|${linkedEvent?.title ? String(linkedEvent.title).slice(0, 18) : '12字内事件标题'}|${linkedEvent?.badgeLabel ? String(linkedEvent.badgeLabel).slice(0, 8) : '6字内地图标'}|选项1标题::选项1简短说明与风险::选择选项1后50~100字生动结果画面::资源或士气变动如口粮-2,士气+2|选项2标题::选项2简短说明与风险::选择选项2后50~100字生动结果画面::士气+3]`,
    ].filter(Boolean).join('\n');
}

// 构造阶段 3（玩家在 IGS 末页选定方案或自由输入后，主AI后台生成完整结局）提示词
export function buildImmersiveEventOutcomePrompt({ event, action, state, linkedEvent = null } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const members = Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
    const npcLine = members.length
        ? members.map((s) => `${s.name}（${s.roleTitle || '成员'}，好感${s.dims?.好感 ?? 0}）`).join('、')
        : '仅营长一人留守（其余同伴均不在场，严禁安排已离队或阵亡角色出场）';
    const res = camp.resources || {};
    const resLine = `口粮${Math.floor(Number(res.food) || 0)}、净水${Math.floor(Number(res.water) || 0)}、木材${Math.floor(Number(res.wood) || 0)}、废铁${Math.floor(Number(res.scrap) || 0)}、药品${Math.floor(Number(res.medicine ?? res.meds) || 0)}、电力${Math.floor(Number(res.power) || 0)}`;
    const activeThreat = state?.threat?.active;
    const readiness = activeThreat ? evaluateThreatReadiness(activeThreat, camp) : null;
    const actionLine = action?.kind === 'custom'
        ? `营长没有采用预设选项，而是亲自采取了自定义方案：「${action.text}」`
        : `营长做出了决断：「${action?.label || action?.text || '介入处置'}」${action?.desc ? `（${action.desc}）` : ''}`;
    const evContextLines = linkedEvent && !event?.openingTurnId
        ? [
            linkedEvent.summary ? `事件背景：${linkedEvent.summary}` : '',
            linkedEvent.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
            linkedEvent.npcName ? `牵涉同伴：${linkedEvent.npcName}` : '',
        ].filter(Boolean).join('\n')
        : '';

    const cluePrompt = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `若营长的追问/调查合情合理地摸清了迫近危机的蛛丝马迹（参考线索：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}），请在文末附加 [surv:clue|igs-event|25字内精炼线索结论|${event?.npcName || '现场调查'}]。`
        : '';
    const resolveTagPrompt = event?.linkedEventId
        ? `并在文末附带 [surv:event-resolve|${event.linkedEventId}|简短结果] 以结案当前地图事件。`
        : '';

    return [
        `[营地沉浸事件·结局结算｜「${event?.title || '营地事件'}」｜第${day}天·${slotName}]`,
        `【当前权威实时状态（一切人数与库存严格以此为准，切勿纠结前文旧状态）】在营同伴：${npcLine}；当前库存：${resLine}；士气：${camp.morale ?? 60}/100。`,
        evContextLines,
        actionLine,
        readiness ? `当前据点备战态势参考：${readiness.label}（${readiness.summary}）。若玩家方案善用了已有布防或情报应给予明显优势回报；若盲目硬干则承担真实代价。` : '',
        cluePrompt,
        '【演出硬性要求】',
        '1. 请承接当前营地事件现场，直接用标准 IGS 舞台标签（[igs-scene:]、[igs-char:]、[igs-thought:]）写出主角按此方案介入处理的全过程、现场反应与尘埃落定的完整结局。',
        `2. 根据处置好坏，在文末合理输出合法数值结算标签（如 [surv:res|资源|+N/-N]、[surv:favor|姓名|微涨/上升/微降|原因]、[surv:morale|+N/-N|原因]、[surv:chronicle|标题|简明经过]），不要再输出 [surv:event-choices]。${resolveTagPrompt}`,
        '3. 【极速精炼约束】请将内部思考压缩在 120 字以内，不要反复核对历史楼层，立刻输出 180~320 字紧凑结局正文与结算标签。',
    ].filter(Boolean).join('\n');
}

// 构造副 API（secondaryLlm）快速动态推演自定义行动的精简提示词（零历史包袱、防 <think> 截断、3~8 秒内出结果弹窗）
export function buildCustomEventSecondaryMessages({ event = null, linkedEvent = null, actionText = '', state = null } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const res = camp.resources || {};
    const resLine = `口粮${Math.floor(Number(res.food) || 0)}、净水${Math.floor(Number(res.water) || 0)}、木材${Math.floor(Number(res.wood) || 0)}、废铁${Math.floor(Number(res.scrap) || 0)}、药品${Math.floor(Number(res.medicine ?? res.meds) || 0)}、电力${Math.floor(Number(res.power) || 0)}`;
    const members = Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
    const npcLine = members.length
        ? members.map((s) => `${s.name}（${s.roleTitle || '成员'}，好感${s.dims?.好感 ?? 0}）`).join('、')
        : '当前仅营长 1 人留守（严禁虚构其他在营同伴）';
    const leadName = state?.survivors?.byId?.lead?.name || '营长';
    const activeThreat = state?.threat?.active;
    const readiness = activeThreat ? evaluateThreatReadiness(activeThreat, camp) : null;
    const clueHint = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `若行动合情合理地探出了外围异动线索（参考：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}），可填 25 字内 clueText；否则留空串。`
        : 'clueText 留空串。';

    const systemPrompt = [
        '你是末日生存游戏《末日求生卡》的即时事件裁判，负责针对营长的【自定义行动】进行合情合理的动态结果推演，并输出用于结果弹窗的结构化 JSON。',
        '强硬规则：',
        '1. 严格以给定的当前在营人数与物资库存为准，严禁虚构不在名单里的营地成员。',
        '2. 巧妙、谨慎、借势的行动给予正向收益或削弱威胁；鲁莽、空手套白狼或代价明显的行动给予真实损耗或小幅挫败。',
        '3. outcomeText 写成 90~180 字有画面感的现场经过与落定结果，严禁出现“（士气+2）”“系统结算”等数值括号或元叙事。',
        '4. 资源 key 仅限 wood / food / water / scrap / medicine / power，单资源变动范围 -4~+6，morale 范围 -5~+6，favorDelta 范围 -8~+10（无牵涉同伴时为 0），raidWeaken 范围 0~5。',
        '5. 请极度精简思考（不超过 80 字），直接输出严格合法的紧凑 JSON 对象，不要输出任何额外说明。',
        'JSON 模板：',
        '{"badgeLabel":"4~6字结果徽标如巧计稳局/涉险得手/小有损耗","tone":"good|accent|bad","outcomeText":"90~180字生动结果描写","effects":{"resources":{"scrap":0,"food":0},"morale":2,"favorDelta":0,"raidWeaken":0},"clueText":""}',
    ].join('\n');

    const userPrompt = [
        `第 ${day} 天·${slotName}｜据点「${camp.name || '避难所'}」｜营长：${leadName}｜士气 ${camp.morale ?? 60}/100｜防御 ${camp.defense ?? 0}`,
        `当前在营同伴：${npcLine}`,
        `当前库存：${resLine}`,
        readiness ? `防务态势：${readiness.label}（${readiness.summary}）` : '',
        `事件标题：${event?.title || linkedEvent?.title || '营地事件'}`,
        linkedEvent?.summary ? `事件概要：${linkedEvent.summary}` : '',
        linkedEvent?.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
        (event?.npcName || linkedEvent?.npcName) ? `牵涉角色：${event?.npcName || linkedEvent?.npcName}` : '',
        `营长的自定义行动：「${cleanText(actionText, 240)}」`,
        clueHint,
        '请直接输出该自定义行动的动态推演结果 JSON。',
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

// 容错解析副 API 返回的自定义行动动态推演 JSON 并严格钳位数值
export function parseCustomEventSecondaryResult(rawText, { event = null, actionText = '', campResources = null, hasNpc = false } = {}) {
    let text = String(rawText ?? '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .trim();
    if (!text) return { ok: false, reason: 'empty-secondary-response' };

    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) text = fence[1].trim();
    let parsed = null;
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        const candidate = text.slice(firstBrace, lastBrace + 1);
        try {
            parsed = JSON.parse(candidate);
        } catch {
            try {
                parsed = JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
            } catch {
                parsed = null;
            }
        }
    }

    if (!parsed || typeof parsed !== 'object') {
        // 若副模型输出了纯中文结果段落但漏了外层 JSON，兜底抽取正文与保守变动，避免白跑一次请求
        const fallbackProse = extractOutcomeNarrativeExcerpt(text, 260);
        if (!fallbackProse || fallbackProse.length < 16 || /[{}\[\]]/.test(fallbackProse.slice(0, 20))) {
            return { ok: false, reason: 'invalid-secondary-json' };
        }
        const inferred = parsePresetEffectsSpec(fallbackProse, { allowFreeTextInfer: true, campResources });
        return {
            ok: true,
            badgeLabel: '处置落定',
            tone: 'good',
            outcomeText: fallbackProse,
            effects: Object.keys(inferred.effects || {}).length ? inferred.effects : { morale: 1 },
            clueText: '',
        };
    }

    const rawOutcome = cleanText(parsed.outcomeText || parsed.result || parsed.narrative || '', 300)
        .replace(/[（(][^）)]*[+\-＋－]\d+[^）)]*[）)]\s*$/g, '')
        .trim();
    if (rawOutcome.length < 10) {
        return { ok: false, reason: 'empty-outcome-text' };
    }

    const ALLOWED_RES = new Set(['wood', 'food', 'water', 'scrap', 'medicine', 'power']);
    const rawEff = parsed.effects && typeof parsed.effects === 'object' ? parsed.effects : {};
    const resources = {};
    for (const [rawKey, rawVal] of Object.entries(rawEff.resources || {})) {
        const key = rawKey === 'meds' ? 'medicine' : String(rawKey || '').trim().toLowerCase();
        if (!ALLOWED_RES.has(key)) continue;
        let delta = clampPresetNum(rawVal, -4, 6);
        if (delta < 0 && campResources && typeof campResources === 'object') {
            const have = Math.max(0, Math.floor(Number(campResources[key] ?? (key === 'medicine' ? campResources.meds : 0)) || 0));
            delta = have <= 0 ? 0 : -Math.min(have, Math.abs(delta));
        }
        if (delta !== 0) resources[key] = delta;
    }

    const effects = {};
    if (Object.keys(resources).length) effects.resources = resources;
    const morale = clampPresetNum(rawEff.morale, -5, 6);
    if (morale !== 0) effects.morale = morale;
    const favorDelta = hasNpc ? clampPresetNum(rawEff.favorDelta, -8, 10) : 0;
    if (favorDelta !== 0) effects.favorDelta = favorDelta;
    const raidWeaken = clampPresetNum(rawEff.raidWeaken, 0, 5);
    if (raidWeaken > 0) effects.raidWeaken = raidWeaken;
    if (!Object.keys(effects).length) {
        effects.morale = parsed.tone === 'bad' ? -1 : 1;
    }

    const badgeLabel = cleanText(parsed.badgeLabel || '处置落定', 12) || '处置落定';
    const tone = ['good', 'accent', 'bad'].includes(String(parsed.tone || '').toLowerCase())
        ? String(parsed.tone).toLowerCase()
        : (morale < 0 ? 'accent' : 'good');
    const clueText = cleanText(parsed.clueText || '', 80);

    return {
        ok: true,
        badgeLabel,
        tone,
        outcomeText: rawOutcome,
        effects,
        clueText,
    };
}

const PREGEN_MAX_RETRIES_DEFAULT = 3;
const PREGEN_RETRY_BASE_MS_DEFAULT = 15000;

// 持久化双阶段沉浸式事件状态机
export function createCampEventRunner({
    storage = globalThis?.localStorage || null,
    getScopeKey = () => 'default',
    pregenMaxRetries = PREGEN_MAX_RETRIES_DEFAULT,
    pregenRetryBaseMs = PREGEN_RETRY_BASE_MS_DEFAULT,
    now = () => Date.now(),
} = {}) {
    const maxPregenRetries = Math.max(1, Math.floor(Number(pregenMaxRetries) || PREGEN_MAX_RETRIES_DEFAULT));
    const retryBaseMs = Math.max(0, Math.floor(Number(pregenRetryBaseMs) ?? PREGEN_RETRY_BASE_MS_DEFAULT));
    const nowMs = () => {
        try {
            const v = typeof now === 'function' ? Number(now()) : Date.now();
            return Number.isFinite(v) ? v : Date.now();
        } catch {
            return Date.now();
        }
    };
    let loadedScope = null;
    let current = null;
    let readyByEventId = {}; // linkedEventId -> pre-generated opening record（支持地图多个事件各自提前就绪、点一下 0ms 秒进 IGS）
    let pregenFailures = {}; // failureKey -> { retryCount, nextRetryAt, exhausted, lastError, reason, turnId, updatedAt }
    const listeners = new Set();

    function failureKeyOf(linkedEventId = null) {
        const linkKey = linkedEventId ? String(linkedEventId).trim() : '';
        return linkKey || '__generic__';
    }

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
        pregenFailures = {};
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
                    current.lastError = '上次现场处置中断，可继续重试。';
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
        linkedChoices = null,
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
            linkedChoices,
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
        delete pregenFailures[failureKeyOf(linkKey)];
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

    function canPregenerate(linkedEventId = null, { force = false, turnId = null } = {}) {
        ensureLoaded();
        const fKey = failureKeyOf(linkedEventId);
        const rec = pregenFailures[fKey];
        if (!rec) return { ok: true, retryCount: 0, maxRetries: maxPregenRetries };
        const normTurnId = turnId != null && String(turnId).trim() ? String(turnId).trim() : null;
        // 切回合或显式手动强制重试时自动清零失败计数
        if (force || (normTurnId && rec.turnId && rec.turnId !== normTurnId)) {
            resetPregenerateFailures(linkedEventId);
            return { ok: true, retryCount: 0, maxRetries: maxPregenRetries, reset: true };
        }
        if (rec.exhausted || rec.retryCount >= maxPregenRetries) {
            return {
                ok: false,
                reason: 'pregen-retry-exhausted',
                retryCount: rec.retryCount,
                maxRetries: maxPregenRetries,
                lastError: rec.lastError || '',
            };
        }
        const t = nowMs();
        if (rec.nextRetryAt > t) {
            return {
                ok: false,
                reason: 'pregen-cooldown',
                retryCount: rec.retryCount,
                maxRetries: maxPregenRetries,
                nextRetryAt: rec.nextRetryAt,
                remainingMs: rec.nextRetryAt - t,
                lastError: rec.lastError || '',
            };
        }
        return { ok: true, retryCount: rec.retryCount, maxRetries: maxPregenRetries };
    }

    function getPregenerateFailure(linkedEventId = null) {
        ensureLoaded();
        const rec = pregenFailures[failureKeyOf(linkedEventId)];
        return rec ? structuredClone(rec) : null;
    }

    function resetPregenerateFailures(linkedEventId = null) {
        const scopeKey = ensureLoaded();
        let changed = false;
        if (linkedEventId != null && String(linkedEventId).trim()) {
            const linkKey = String(linkedEventId).trim();
            if (pregenFailures[linkKey]) {
                delete pregenFailures[linkKey];
                changed = true;
            }
            if (readyByEventId[linkKey]?.phase === 'error' && readyByEventId[linkKey]?.retryStage === 'pregenerate') {
                delete readyByEventId[linkKey];
                changed = true;
            }
            if (current && current.linkedEventId === linkKey && current.phase === 'error' && current.retryStage === 'pregenerate') {
                current = null;
                changed = true;
            }
        } else {
            if (Object.keys(pregenFailures).length > 0) {
                pregenFailures = {};
                changed = true;
            }
            for (const [k, rec] of Object.entries(readyByEventId)) {
                if (rec?.phase === 'error' && rec?.retryStage === 'pregenerate') {
                    delete readyByEventId[k];
                    changed = true;
                }
            }
            if (current && current.phase === 'error' && current.retryStage === 'pregenerate') {
                current = null;
                changed = true;
            }
        }
        if (changed) {
            persist(scopeKey);
            notify();
        }
    }

    function markPregenerateFailed(linkedEventId = null, opts = {}) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEventId ? String(linkedEventId).trim() : null;
        const fKey = failureKeyOf(linkKey);
        const optionsObj = opts && typeof opts === 'object' ? opts : {};
        const prev = pregenFailures[fKey];
        const retryCount = optionsObj.pause === true
            ? maxPregenRetries
            : (Number(prev?.retryCount || 0) + 1);
        const exhausted = retryCount >= maxPregenRetries;
        const t = nowMs();
        const backoffMs = exhausted ? 0 : retryBaseMs * (2 ** Math.max(0, retryCount - 1));
        const lastError = String(optionsObj.error || optionsObj.message || optionsObj.reason || '事件预生成失败').slice(0, 160);
        const normTurnId = optionsObj.turnId != null && String(optionsObj.turnId).trim()
            ? String(optionsObj.turnId).trim()
            : (prev?.turnId || null);

        const failureRecord = {
            retryCount,
            maxRetries: maxPregenRetries,
            nextRetryAt: exhausted ? Infinity : (t + backoffMs),
            backoffMs,
            exhausted,
            lastError,
            reason: String(optionsObj.reason || (optionsObj.pause ? 'pregen-paused' : 'pregen-failed')),
            turnId: normTurnId,
            updatedAt: t,
        };
        pregenFailures[fKey] = failureRecord;

        if (exhausted) {
            // 达到重试上限或被暂停：转入可控 error 态停止后台轮询，等待外部手动重置或切回合重置
            if (linkKey && readyByEventId[linkKey]?.phase === 'pregenerating') {
                readyByEventId[linkKey] = {
                    ...readyByEventId[linkKey],
                    phase: 'error',
                    retryStage: 'pregenerate',
                    retryCount,
                    maxRetries: maxPregenRetries,
                    lastError,
                    updatedAt: t,
                };
            }
            if (current && current.phase === 'pregenerating' && (!linkKey || current.linkedEventId === linkKey)) {
                current = {
                    ...current,
                    phase: 'error',
                    retryStage: 'pregenerate',
                    retryCount,
                    maxRetries: maxPregenRetries,
                    lastError,
                    updatedAt: t,
                };
            }
        } else {
            if (linkKey && readyByEventId[linkKey]?.phase === 'pregenerating') {
                delete readyByEventId[linkKey];
            }
            if (current && current.phase === 'pregenerating' && (!linkKey || current.linkedEventId === linkKey)) {
                current = null;
            }
        }
        persist(scopeKey);
        notify();
        return structuredClone(failureRecord);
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

    function beginCustomProcessingForEvent({ linkedEvent, action, day = 1 } = {}) {
        const scopeKey = ensureLoaded();
        const linkKey = linkedEvent?.id ? String(linkedEvent.id).trim() : null;
        const base = (linkKey && readyByEventId[linkKey]) || (current && linkKey && current.linkedEventId === linkKey ? current : null);
        const rec = {
            ...(base || {
                eventId: linkKey ? `imev_${linkKey}` : `imev_custom_${Date.now().toString(36).slice(-4)}`,
                linkedEventId: linkKey,
                stageOnly: false,
                staged: false,
                day: Number(day) || Number(linkedEvent?.day) || 1,
                title: linkedEvent?.title || linkedEvent?.badgeLabel || '营地事件',
                badgeLabel: linkedEvent?.badgeLabel || String(linkedEvent?.title || '营地事件').slice(0, 8),
                anchorType: linkedEvent?.npcId ? 'npc' : (linkedEvent?.anchorType || 'lot'),
                anchorId: linkedEvent?.anchorId || 'lot-core',
                npcName: linkedEvent?.npcName || '',
                xPct: Number.isFinite(Number(linkedEvent?.xPct)) ? Number(linkedEvent.xPct) : 50,
                yPct: Number.isFinite(Number(linkedEvent?.yPct)) ? Number(linkedEvent.yPct) : 45,
                openingTurnId: null,
                openingOrdinal: null,
                openingInput: '',
                openingBody: '',
                expectedSessionId: null,
                expectedBranchId: null,
                choices: [],
                outcomeTurnId: null,
                outcomeOrdinal: null,
                outcomeNarrative: '',
                settlementLines: [],
            }),
            phase: 'processing',
            chosenAction: {
                kind: 'custom',
                choiceId: 'custom',
                label: String(action?.label || action?.text || '亲自处置').trim().slice(0, 48),
                desc: '',
                text: String(action?.text || action?.label || '').trim().slice(0, 320),
            },
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        current = rec;
        // 绝不把 processing 态写入 readyByEventId（readyByEventId 仅存 opening-ready / pregenerating 缓存），杜绝切事件时旧气泡残留「▶ 处理中」串台！
        persist(scopeKey);
        notify();
        return getState();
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
        const outcomeNarrative = extractOutcomeNarrativeExcerpt(bodyText, 340);
        current = {
            ...current,
            phase: 'outcome-ready',
            outcomeTurnId: turnId || null,
            outcomeOrdinal: Number.isInteger(ordinal) ? ordinal : null,
            outcomeNarrative,
            settlementLines,
            lastError: '',
            retryStage: '',
            updatedAt: Date.now(),
        };
        if (current.linkedEventId && readyByEventId[current.linkedEventId]) {
            delete readyByEventId[current.linkedEventId];
        }
        persist(scopeKey);
        notify();
        return getState();
    }

    function markOutcomeError({ eventId, error = '现场处置中断' } = {}) {
        const scopeKey = ensureLoaded();
        if (!current || (eventId && current.eventId !== eventId)) return null;
        current = {
            ...current,
            phase: 'error',
            retryStage: 'outcome',
            lastError: String(error || '现场处置中断').slice(0, 160),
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
        canPregenerate,
        getPregenerateFailure,
        resetPregenerateFailures,
        beginPregenerate,
        markOpeningReady,
        markOpeningCommitted,
        markPregenerateFailed,
        activateLinkedEvent,
        clearLinkedEvent,
        beginCustomProcessingForEvent,
        beginProcessingOutcome,
        markOutcomeReady,
        markOutcomeError,
        completeEvent,
        subscribe,
    };
}
