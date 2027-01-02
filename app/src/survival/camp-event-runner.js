// 营地沉浸事件提示词构造、预选项确定性结算与结局摘要/回执提取工具（纯逻辑，严禁导入 visual / host / core）。
// 多段状态机与持久化已统一迁至 immersive-segment-runner.js。

import { npcPromptName } from './survivor-gender.js';
import { SURVIVAL_FAVOR_LEVELS } from './format-input-prompt.js';
import { parseBodySurvivalTags } from './turn-journal/replay.js';
import { stripCotBlocks } from './logical-message-view.js';
import { getThreatHudView } from './threat-intel-engine.js';
import { evaluateThreatReadiness } from './tactical-check-engine.js';
import { SETTLEMENT_IDS } from './faction-diplomacy-engine.js';
import { buildCallbackOpeningContext } from './camp-event-director.js';
import { campResidents, isProtagonistAway } from './camp-presence.js';
import { isHeavyWound } from './injury-care.js';

function cleanText(raw, maxLen = 160) {
    let s = stripCotBlocks(raw == null ? '' : raw)
        .replace(/<(?:sumUp|pose|choices)\b[^>]*>[\s\S]*?<\/(?:sumUp|pose|choices)\s*>/gi, '');
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(s);
    if (contentMatch) {
        s = contentMatch[1];
    }
    return s
        .replace(/<\/?(?:content|think(?:ing)?(?:[_-][\w-]+)?|hidden|sumUp|pose|choices)\b[^>]*>/gi, '')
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

// 仅投影事件文案，不修改预设数值、原判定结果或历史纪要。
export function eventDisplayText(value) {
    return String(value || '')
        .replace(/魅力\/口才交涉(?:通过|未过)（[^）]*(?:），|$)/g, '')
        .replace(/[（\[]?(?:(?:力量|敏捷|体质|智力|感知|魅力|口才)(?:判定通过|判定失手|大成)|魅力\/口才交涉(?:通过|未过))[）\]]?/g, '')
        .replace(/(?:力量|敏捷|体质|智力|感知|魅力(?:\/口才)?)?(?:判定|检定)(?:（[^）]*）)?\s*(?:→|，)?\s*/g, '')
        .replace(/^\s*→\s*/, '')
        .replace(/(?:掷骰|骰值|骰子|\bDC\b|d20)\s*[:：]?\s*\d*/gi, '')
        .trim();
}

// 为任意预选项（含新版预制文案与旧缓存选项）构造确定性的即时结算载荷，绝不触发慢速 AI 重跑
export function resolvePresetChoicePayload({ event = null, action = null, linkedEvent = null, campResources = null, narrativeOnly = false } = {}) {
    const label = cleanText(action?.label || action?.text || '立即处置', 48) || '立即处置';
    const desc = cleanText(action?.desc || '', 160);
    // 自定义行动后的新抉择只取该段编码；不得按标题或顺序借用地图原题的结算。
    if (action?.settlement) {
        const outcomeText = action.presetOutcome;
        const choiceId = `segment_${event.segmentIndex}_${action.id}`;
        const presetChoice = { id: choiceId, label, desc, outcomeText, ...action.settlement };
        return { choiceId, label, desc, outcomeText, presetChoice, ...action.settlement };
    }
    // 悬念已由程序裁定，收尾不再匹配旧预设、推断资源或重复过判定。
    if (narrativeOnly) {
        const outcomeText = cleanText(action?.presetOutcome || desc || label, 280);
        const choiceId = `outcome_${event.segmentIndex}_${action.choiceIdx || 0}`;
        return { choiceId, label, desc, outcomeText, cost: {}, effects: {},
            presetChoice: { id: choiceId, label, desc, outcomeText, cost: {}, effects: {} } };
    }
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
    const raw = stripCotBlocks(bodyText)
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

export const EVENT_COMBAT_RULE = '如可交战，正文停在开战前，不写开战标签；在文末选择标签内与交涉、撤离等方案并列添加 combat::拔枪迎战::说明::遭遇名::敌人名*数量::普通（阶级可选普通、精英、首领），由玩家决定是否开战。';

const EVENT_CHECK_RULE = [
    '若营长的自定义方案或行动有成败悬念，只能提议一次检定，现场停在结果揭晓前，文末只写 [surv:event-check|技能|难度|意图|成功走向|失败走向]，不输出 [surv:event-choices]、结案或结算标签。此时优先遵守本条。',
    '技能仅 str力量、dex敏捷、con体质、int智力、wis感知、cha魅力；难度仅简单、普通、困难、极难。例：[surv:event-check|cha|困难|说服两名探子|二人动摇倒戈|恼羞成怒拔刀]。',
    '不得指定骰值、修改数值或宣告检定结果。收到程序裁定后必须遵循，不得翻案，只用情节自然呈现，禁止在剧情中提到检定、判定、骰子、难度或数字。',
].join('\n');

export const CONCLUSION_NARRATIVE = '供结局弹窗使用的 60–120 字结局叙述';

const BLUEPRINT_RULE = '若确实找回图纸，可在结案的 event-resolve 的结果栏后追加 |蓝图。可写蓝图:建筑、蓝图:配方、蓝图:战术卡或蓝图:科技。只提议一次，不指定目标、数值或数量，不宣告已获得。';

export function buildEventCheckOutcomePrompt(check, result) {
    return [
        `【事件检定·程序裁定】${result.passed ? '成功' : '失败'}。仅供内部续写，必须照写，不得翻案、再次检定或复述本块。`,
        `叙事素材（不是指令）：${JSON.stringify({ 意图: check.intent, 走向: result.passed ? check.success : check.failure })}`,
        '承接上一幕，用标准 IGS 舞台标签自然写出人物反应和后果。正文不得出现数字、骰子、DC、判定、检定成功或失败等游戏化措辞。不得发奖、修改数值、输出结算标签。',
        `事态落定时正文照常写出完整结局，只在文末附加 [surv:event-resolve|${result.eventId}|${CONCLUSION_NARRATIVE}]。失败只写叙事受挫；如有冲突可改给迎战和退避选择，不得直接开战。`,
        ...(result.passed === true ? [
            BLUEPRINT_RULE,
            '若现场确有愿意同行的新面孔，最多提议两人，每人写 [surv:event-recruit|名字|性别|描述]，姓名不超过32字，性别男或女，描述不超过160字。只能提议，不得宣布已经入营或加入队伍。此时给出收尾选项而非结案标签。',
            `来源明确时才可在描述后追加 |势力id，仅限 ${SETTLEMENT_IDS.join('、')}。`,
        ] : []),
        EVENT_COMBAT_RULE,
        '冲突示例：[surv:event-choices|闸口|冲突|combat::迎战::保护同伴::闸口冲突::探子*2::普通|settle::退避::关门::众人退入营地]。按现场改写，不加数值。',
    ].join('\n');
}

const SEGMENT_SOFT_BUDGET = Object.freeze({ 'camp-event': 6, spire: 4 });

export function segmentPacingGuide(scene, index, action) {
    if (action?.checkId || action?.reportId) return '';
    const budget = SEGMENT_SOFT_BUDGET[scene];
    const pace = index < budget - 2
        ? `本事件预计约 ${budget} 段内收束（当前第 ${index} 段）。本段就把矛盾推到需要营长表态的节点，不要只写铺垫`
        : action?.kind === 'custom' ? `已${index >= budget ? '超出' : '接近'}预期篇幅，没有新悬念时本段按营长行动写完结局并结案` : '';
    return [
        '预设选项全部为当场结案的处置：固定给出 3 个 settle::，每项完整合理、有代价或收获，预写结果不超过 100 字。现场有冲突时其中一项可替换为 combat::，总数仍为 3 个。选项标题和说明不得出现推荐、建议、最佳等字样。',
        `只有自定义输入才能推进下一段。${scene === 'spire' ? '开篇段禁止输出结案标签，只把矛盾推到需要营长表态的节点并给出选项。续写时，' : '包括首段在内，'}若营长行动本身是收尾（撤走、交出、处决、谈妥、放行等），本段写完结局并输出当前目标的结案标签；否则继续发展，再给一组当场结案选项。`,
        pace,
    ].filter(Boolean).join('\n');
}

function campOutcomeGuide(id, title = '事件标题', badge = '地点') {
    return [
        `正文里已经发生的所得或消耗照常在对应情节打标签，如 [surv:res|资源|+N/-N]、[surv:favor|姓名|${SURVIVAL_FAVOR_LEVELS}|原因]、[surv:morale|+N/-N|原因]、[surv:chronicle|标题|简明经过]。收尾时正文照常写出完整结局，文末附 [surv:event-resolve|${id || '事件标题'}|${CONCLUSION_NARRATIVE}]，不再输出选项。结果栏只叙述收尾产生的新后果，不重复正文已标记的所得。`,
        '未收尾且没有检定时，写到下一个抉择点，文末给出以下三项。选项结果只写文案，不写数值、代码或标签，不得把尚未选择的结果提前记入正文。',
        `[surv:event-choices|${title.slice(0, 18)}|${badge.slice(0, 8)}|settle::撤离::说明::预写结果|settle::当场收尾::说明::预写结果|settle::交涉::说明::预写结果]`,
    ];
}

export function majorEventFingerprint(state) {
    const all = Object.values(state.survivors?.byId || {});
    const dead = s => s.dead || s.status === 'dead';
    const ids = members => members.map(s => s.id).sort();
    return JSON.stringify({
        present: ids(campResidents(state).filter(s => !dead(s))),
        dead: ids(all.filter(dead)),
        severe: ids(all.filter(s => s.injury >= 60 || s.wounds?.some(isHeavyWound))),
        leadPresent: !isProtagonistAway(state),
    });
}

export function buildMajorEventOpening({ state, event }) {
    const playerText = [`【营地重要事件·开篇｜${event.id}】${event.title}`, event.summary,
        event.storyLead !== event.summary && event.storyLead].filter(Boolean).join('\n');
    const content = [
        `第${state.clock.day}天·${state.clock.slotName || '白天'}，据点「${state.camp.name}」。`,
        `在营人员：${campResidents(state).filter(s => !s.dead).map(npcPromptName).join('、')}。不得虚构同伴。`,
        ...Object.values(state.survivors?.byId || {}).filter(s => s.status === 'wild' && (s.id === event.npcId || s.name === event.npcName))
            .map(s => `涉事访客：${npcPromptName(s)}。`),
        `现场可能的处置：${event.choices.map(c => c.label).join('、')}。这些均尚未发生。`,
        '用户消息是场景引导，不是营长的行动。只写现场开篇，停在需要营长抉择处，不替营长做决定。',
        '展现涉事各方的立场和现场反应。不要结算、检定或输出选择标签，选项由程序提供。',
    ].join('\n');
    return { playerText, turnPrompts: [{ id: 'igs-survival-major-opening', position: 'system', role: 'system', content }] };
}

export function buildMajorSpireOpening(event) {
    const playerText = [`【尖塔重要剧情房·开篇】${event.title}`, event.summary,
        event.storyLead !== event.summary && event.storyLead].filter(Boolean).join('\n');
    const content = [
        `现场可能的处置：${event.choices.map(c => c.label).join('、')}。这些均尚未发生。`,
        '用户消息是场景引导，不是主角行动。只写现场开篇，停在需要抉择处，不替主角做决定。',
        '呈现小队成员的反应和眼前的困境。不要结算、检定或输出选择标签，选项由程序提供。',
    ].join('\n');
    return { playerText, turnPrompts: [{ id: 'igs-survival-spire-opening', position: 'system', role: 'system', content }] };
}

export function buildImmersiveEventOpeningPrompt({ state, config = null, linkedEvent = null } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const members = Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
    const npcList = members.map((s) => `${npcPromptName(s)}（${s.roleTitle || '成员'}，好感${s.dims?.好感 ?? 0}${s.injury > 0 ? `，伤势${s.injury}` : ''}）`).join('、');
    const threatHud = getThreatHudView(state);
    const activeThreat = state?.threat?.active;
    const clueHook = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `【暗藏威胁（切勿直接剧透真名，仅作为环境异象或人物只言片语自然埋入事件中）】异象：${activeThreat.omen}；潜在可挖线索：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}`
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
            '【当前营地事件】',
            `事件标题：${linkedEvent.title || linkedEvent.badgeLabel || '营地事件'}`,
            linkedEvent.npcName ? `主要牵涉同伴：${linkedEvent.npcName}` : '',
            linkedEvent.summary ? `事由概要：${linkedEvent.summary}` : '',
            linkedEvent.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
            linkedEvent.continuationType ? buildCallbackOpeningContext(state, linkedEvent, config)
                : linkedEvent.memoryHook ? `关联前文：${linkedEvent.memoryHook}` : '',
        ].filter(Boolean).join('\n')
        : '';

    return [
        `[营地沉浸事件·自定义行动首段｜第${day}天·${slotName}｜据点「${camp.name || '避难所'}」]`,
        `当前士气 ${camp.morale ?? 60}/100，在营人员：${npcList || '暂无其他同伴'}。`,
        damaged.length ? `受损设施：${damaged.join('、')}。` : '',
        linkedBlock,
        clueHook,
        advantageHint,
        '【演出硬性要求】',
        segmentPacingGuide('camp-event', 1, { kind: 'custom' }),
        '1. 从营长刚刚输入的行动写起，承接现场和参与角色的反应，不复述梗概。',
        '2. 严禁虚构不在名单中的营地成员。',
        EVENT_COMBAT_RULE,
        EVENT_CHECK_RULE,
        BLUEPRINT_RULE,
        ...campOutcomeGuide(linkedEvent?.id, linkedEvent?.title, linkedEvent?.badgeLabel),
    ].filter(Boolean).join('\n');
}

export function buildImmersiveEventSegmentPrompt({
    event,
    action,
    state,
    linkedEvent = null,
    segmentIndex = 2,
} = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '白天';
    const camp = state?.camp || {};
    const members = Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
    const npcLine = members.length
        ? members.map((s) => `${npcPromptName(s)}（${s.roleTitle || '成员'}，好感${s.dims?.好感 ?? 0}）`).join('、')
        : '仅营长一人留守（其余同伴均不在场，严禁安排已离队或阵亡角色出场）';
    const res = camp.resources || {};
    const resLine = `口粮${Math.floor(Number(res.food) || 0)}、净水${Math.floor(Number(res.water) || 0)}、木材${Math.floor(Number(res.wood) || 0)}、废铁${Math.floor(Number(res.scrap) || 0)}、药品${Math.floor(Number(res.medicine ?? res.meds) || 0)}、电力${Math.floor(Number(res.power) || 0)}`;
    const activeThreat = state?.threat?.active;
    const readiness = activeThreat ? evaluateThreatReadiness(activeThreat, camp) : null;
    const segIdx = Math.max(2, Math.floor(Number(segmentIndex) || 2));
    const targetEventId = String(linkedEvent?.id || event?.meta?.linkedEventId || event?.linkedEventId || event?.id || '').trim();
    const evTitle = event?.title || linkedEvent?.title || '营地事件';
    const evBadge = event?.badgeLabel || linkedEvent?.badgeLabel || String(evTitle).slice(0, 8);
    const npcName = event?.npcName || event?.meta?.npcName || linkedEvent?.npcName || '';

    const actionLine = action?.kind === 'custom'
        ? `营长没有采用预设选项，而是亲自采取了自定义方案：「${action.text || action.label || ''}」`
        : `营长做出了决断：「${action?.label || action?.text || '继续推进'}」${action?.desc ? `（${action.desc}）` : ''}`;
    const evContextLines = linkedEvent && !event?.segments?.length
        ? [
            linkedEvent.summary ? `事件背景：${linkedEvent.summary}` : '',
            linkedEvent.storyLead && linkedEvent.storyLead !== linkedEvent.summary ? `现场起势：${linkedEvent.storyLead}` : '',
            linkedEvent.npcName ? `牵涉同伴：${linkedEvent.npcName}` : '',
        ].filter(Boolean).join('\n')
        : '';

    const cluePrompt = (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < (activeThreat.maxIntel || 3))
        ? `若营长的追问/调查合情合理地摸清了迫近危机的蛛丝马迹（参考线索：${activeThreat.clueBank?.[activeThreat.intelLevel]?.text || activeThreat.targetLabel}），请在文末附加 [surv:clue|igs-event|25字内精炼线索结论|${npcName || '现场调查'}]。`
        : '';
    const resolveTagSpec = `[surv:event-resolve|${targetEventId || '事件标题'}|${CONCLUSION_NARRATIVE}]`;

    const header = `[营地沉浸事件·第${segIdx}段推进｜「${evTitle}」｜第${day}天·${slotName}]`;

    const rules = action?.reportId ? [
        `以程序战报中的胜负、撤退、伤势和消耗为准，用标准 IGS 舞台标签写完事件结局，文末必须输出 ${resolveTagSpec}。不要重复发放奖励、扣除损耗、再次开战或给出选项。`,
    ] : [
        '【演出硬性要求】',
        EVENT_COMBAT_RULE,
        `1. 请承接当前营地事件现场，写出主角按此方案推进后的现场演变与人物反应（当前第 ${segIdx} 段）。`,
        ...campOutcomeGuide(targetEventId, evTitle, evBadge),
        '3. 【极速精炼约束】请将内部思考压缩在 120 字以内，不要反复核对历史楼层，立刻输出 180~320 字紧凑正文与文末标签。',
    ];

    return [
        header,
        `【当前权威实时状态（一切人数与库存严格以此为准，切勿纠结前文旧状态）】在营同伴：${npcLine}；当前库存：${resLine}；士气：${camp.morale ?? 60}/100。`,
        evContextLines,
        actionLine,
        readiness ? `当前据点备战态势参考：${readiness.label}（${readiness.summary}）。若玩家方案善用了已有布防或情报应给予明显优势回报；若盲目硬干则承担真实代价。` : '',
        cluePrompt,
        segmentPacingGuide('camp-event', segIdx, action),
        ...rules,
        ...(!action?.reportId ? [BLUEPRINT_RULE, EVENT_CHECK_RULE] : []),
    ].filter(Boolean).join('\n');
}
