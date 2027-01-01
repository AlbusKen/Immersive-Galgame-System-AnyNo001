// 营地纪要记录与混合记忆召回纯函数引擎：
// - 统一管理小队代行探险纪要、主角亲征探险纪要、NPC 互动纪要、特殊事件与 NPC 自主处置纪要；
// - 每条纪要均包含结构化「概要（overview）」「经过详情（details）」「结果变动（impact）」「参与人与标签（participants/tags）」「显著度（salience）」，
//   同时保留兼容字段 summary 供旧逻辑与联合召回使用；
// - 支持同时从回合重放账本（state.chronicles）与数据库 ACU 纪要表（零层分支快照）经 BM25F 混合引擎召回相关条目；
// - 严禁导入 visual / host / core。

import { isSurvivalGhostRecord } from '../data/shujuku/record-model.js';
import { isLedgerCovered, participantNames } from './camp-ledger-compression.js';
import { revealsPrivateRole } from './camp-intrigue-engine.js';
import {
    inferChronicleSalience,
    parseDayFromText,
    pruneChroniclesBySalience,
    recallCampMemories,
} from './camp-memory-recall.js';

export { inferChronicleSalience, pruneChroniclesBySalience, recallCampMemories };

export const MEMORY_RECALL_COUNT = 30;
export const MEMORY_RECALL_RECENT_TURNS = 2;

export function formatLedgerLine({ day, title, overview, summary }) {
    return `第${day}天｜${title}：${overview || summary}`.replace(/\s+/g, ' ');
}

// 探险以真实出队名单为准，不能把正文提到的姓名当成在场证明。
export function personalLedgerExperience(state, entry, id) {
    const npc = state.survivors?.byId?.[id];
    if (!npc || entry.source === 'chat-clue' || !(entry.day >= (Number(npc.recruitedDay) || 1)
        && entry.day <= (Number(state.clock?.day) || 1))) return null;
    const trip = entry.kind === 'expedition' && state.expeditions?.byId?.[String(entry.id || '').replace(/^chr_exp_/, '')];
    const attended = Array.isArray(trip?.squad) ? trip.squad.includes(id) || trip.leader === id
        : Array.isArray(entry.participants) && (entry.participants.includes(id) || (npc.name && entry.participants.includes(npc.name)));
    if (!attended) return { attended: false };
    const text = uniqueStrings([entry.title, entry.overview, entry.details, !entry.overview && entry.summary]).join('；');
    return { attended: true, text: revealsPrivateRole(text) ? '' : text };
}

// 只按天稳定排序，同日沿用账本顺序。压缩批次只投一次，保留参与人、经过与影响。
export function buildUnsummarizedLedgerBlock(state, { participantId, ambient, batch } = {}) {
    const source = batch || state?.chronicles;
    if (!Array.isArray(source) || !source.length) return '';
    const lines = [];
    for (const entry of source.filter(e => !isLedgerCovered(state.ledgerCursor, e)).sort((a, b) => a.day - b.day)) {
        if (batch) {
            const who = participantNames(state, entry).join('、');
            const fields = [entry.title, who, entry.overview || entry.summary, entry.details, entry.impact];
            lines.push(`第${entry.day}天｜${[...new Set(fields.filter(Boolean))].join('；')}`);
        } else if (participantId != null) {
            const experience = personalLedgerExperience(state, entry, participantId);
            if (!experience?.text) continue;
            lines.push(entry.details || !entry.title || !(entry.overview || entry.summary) ? `第${entry.day}天｜${experience.text}` : formatLedgerLine(entry));
        } else if (ambient) {
            // 环境台词只共享眼下可见的设施，不转述私聊、证词、外出经历和威胁情报。
            if (entry.source === 'survival' && entry.tags?.includes('设施竣工')) lines.push(formatLedgerLine(entry));
        } else {
            lines.push(formatLedgerLine(entry));
        }
    }
    return lines.length ? ['【未总结程序记录】', ...lines].join('\n') : '';
}

function cleanText(text, maxLen = 320) {
    let s = String(text ?? '')
        .replace(/<(?:think|thinking|hidden|sumUp|pose|choices)\b[^>]*>[\s\S]*?<\/(?:think|thinking|hidden|sumUp|pose|choices)\s*>/gi, '');
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(s);
    if (contentMatch) {
        s = contentMatch[1];
    }
    return s
        .replace(/<\/?(?:content|think|thinking|hidden|sumUp|pose|choices)\b[^>]*>/gi, '')
        .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function uniqueStrings(list) {
    return Array.from(new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean)));
}

const SLOT_NAME_TO_INDEX = Object.freeze({
    清晨: 0,
    上午: 0,
    早晨: 0,
    正午: 1,
    白天: 1,
    午后: 1,
    傍晚: 2,
    黄昏: 2,
    深夜: 3,
    夜晚: 3,
    夜间: 3,
});

export function chronicleSlotIndex(entry) {
    if (Number.isInteger(entry?.slotIndex)) {
        return Math.max(0, Math.min(3, entry.slotIndex));
    }
    const name = String(entry?.slotName || '').trim();
    if (Object.prototype.hasOwnProperty.call(SLOT_NAME_TO_INDEX, name)) {
        return SLOT_NAME_TO_INDEX[name];
    }
    return 0;
}

// 纪要按 day + slotIndex + writeSeq（旧纪要缺 writeSeq 时按原数组位置兜底）稳定排序
export function sortChroniclesChronologically(list, { descending = true } = {}) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const decorated = list.map((item, idx) => ({
        item,
        day: Number(item?.day) || 0,
        slot: chronicleSlotIndex(item),
        seq: Number.isFinite(Number(item?.writeSeq)) ? Number(item.writeSeq) : idx,
        idx,
    }));
    decorated.sort((a, b) => (
        (a.day - b.day)
        || (a.slot - b.slot)
        || (a.seq - b.seq)
        || (a.idx - b.idx)
    ));
    if (descending) decorated.reverse();
    return decorated.map((d) => d.item);
}

export function createInitialChroniclesState() {
    return [];
}

export function appendChronicleEntry(state, entry) {
    if (!state) return null;
    if (!Array.isArray(state.chronicles)) state.chronicles = [];
    const title = cleanText(entry?.title, 90);
    const rawOverview = cleanText(entry?.overview, 220);
    const rawDetails = cleanText(entry?.details, 420);
    const rawImpact = cleanText(entry?.impact, 180);
    const rawSummary = cleanText(entry?.summary, 420);
    if (!title && !rawOverview && !rawSummary) return null;

    const overview = rawOverview || rawSummary || title;
    const details = rawDetails || (rawSummary && rawSummary !== overview ? rawSummary : '');
    const impact = rawImpact || '';
    const summary = rawSummary || [overview, details, impact ? `变动：${impact}` : ''].filter(Boolean).join(' ');

    const nextWriteSeq = (Number(state._chronicleWriteSeq) || 0) + 1;
    let id = cleanText(entry?.id || entry?.chronicleId, 96)
        || `chr_${entry?.day || state.clock?.day || 1}_${nextWriteSeq}`;
    let existing = state.chronicles.findLast(c => c.id === id || c.originId === id);
    // 同层结算可补充详情，跨层变更不能覆盖已发布的前缀（包括已确认的条目）。
    let originId;
    if (existing && existing.writeSeq <= state.ledgerFloors?.at(-1)?.through) {
        if (existing.title === title && existing.summary === summary && existing.overview === overview
            && existing.details === details && existing.impact === impact
            && (entry.participants || []).every(name => existing.participants.includes(name))
            && (entry.tags || []).every(tag => existing.tags.includes(tag))) return existing;
        originId = id;
        id = `${originId}:${nextWriteSeq}`;
        existing = null;
    }
    if (existing) {
        if (title) existing.title = title;
        if (overview) existing.overview = overview;
        if (details) existing.details = details;
        if (impact) existing.impact = impact;
        if (summary) existing.summary = summary;
        if (entry?.participants) existing.participants = uniqueStrings([...(existing.participants || []), ...entry.participants]);
        if (entry?.tags) existing.tags = uniqueStrings([...(existing.tags || []), ...entry.tags]);
        existing.salience = inferChronicleSalience({ ...existing, ...(entry?.salience ? { salience: entry.salience } : {}) });
        return existing;
    }

    state._chronicleWriteSeq = nextWriteSeq;
    const resolvedSlotName = cleanText(entry?.slotName || state.clock?.slotName || '', 16);
    const resolvedSlotIndex = Number.isInteger(entry?.slotIndex)
        ? Math.max(0, Math.min(3, entry.slotIndex))
        : (entry?.slotName
            ? chronicleSlotIndex({ slotName: resolvedSlotName })
            : (Number.isInteger(state.clock?.slotIndex)
                ? state.clock.slotIndex
                : (Number.isInteger(state.clock?.slot) ? state.clock.slot : chronicleSlotIndex({ slotName: resolvedSlotName }))));

    const record = {
        id,
        ...(originId && { originId }),
        kind: cleanText(entry?.kind || 'note', 32) || 'note', // 'expedition' | 'interaction' | 'event' | 'raid' | 'note'
        day: Number(entry?.day) || state.clock?.day || 1,
        slotName: resolvedSlotName,
        slotIndex: resolvedSlotIndex,
        writeSeq: nextWriteSeq,
        title: title || '营地纪要',
        overview,
        details,
        impact,
        summary,
        participants: uniqueStrings(entry?.participants || []),
        location: cleanText(entry?.location || '', 64),
        outcome: cleanText(entry?.outcome || '', 48),
        tags: uniqueStrings(entry?.tags || []),
        turnId: entry?.turnId || null,
        ordinal: Number.isInteger(entry?.ordinal) ? entry.ordinal : null,
        source: cleanText(entry?.source || 'survival', 32),
    };
    record.salience = inferChronicleSalience({ ...record, ...(entry?.salience ? { salience: entry.salience } : {}) });
    state.chronicles.push(record);
    return record;
}

// 只裁剪营地时间线的已归档部分。历史重放和草稿运算均需先看到完整的程序事实。
export function trimLedgerTimeline(state) {
    if (state.chronicles.length <= 140 || !state.ledgerCursor?.through) return;
    const archived = [];
    const pending = [];
    for (const entry of state.chronicles) {
        (isLedgerCovered(state.ledgerCursor, entry) ? archived : pending).push(entry);
    }
    const slots = 140 - pending.length;
    const kept = slots > 0
        ? pruneChroniclesBySalience(archived, { maxTotal: slots, maxProtected: Math.min(64, slots) })
        : [];
    state.chronicles = [...kept, ...pending];
}

// 为非主角外派小队编写包含「概要 + 经过详情 + 结果变动」的完整探险纪要
export function formatDelegatedExpeditionChronicle({
    expedition,
    dest = null,
    squadNames = [],
    destName = '废土探索点',
    succeeded = true,
    lootText = '无明显收获',
    casualtiesText = '全员平安无伤',
    day = 1,
    slotName = '白天',
} = {}) {
    const names = uniqueStrings(squadNames);
    const who = names.length ? names.join('、') : (expedition?.squad || []).join('、') || '外派小队';
    const countLabel = names.length > 1 ? `共${names.length}人小队` : '单人侦搜';
    const title = `第${day}天·${destName}小队探险纪要`;

    const overview = succeeded
        ? `${who}（${countLabel}）奉命探查「${destName}」，顺利摸清废墟并满载返营。`
        : `${who}（${countLabel}）前往「${destName}」搜寻物资途中遭遇险情，边撤边抢收部分补给后勉强脱身。`;

    // 按目的地规划节点与地貌特征生成具体经历过程，避免千篇一律一句话
    const nodes = Array.isArray(expedition?.nodes) ? expedition.nodes : [];
    const beats = [];
    if (dest?.description) {
        beats.push(`抵达「${destName}」后，队员沿着${cleanText(dest.description, 44)}外围交替警戒推进。`);
    } else {
        beats.push(`小队自营地南路出发抵达「${destName}」，先确认退路与制高点后分头展开搜查。`);
    }
    const encounterNode = nodes.find((n) => n?.kind === 'encounter');
    const survivorNode = nodes.find((n) => n?.kind === 'survivor');
    const lootNodes = nodes.filter((n) => n?.kind === 'loot');
    if (encounterNode) {
        beats.push(succeeded
            ? `途中察觉「${encounterNode.enemyName || '游荡敌对目标'}」动静，${names[0] || who}沉着带队借废墟掩体巧妙绕开并顺势清扫了侧翼储藏间。`
            : `中途与「${encounterNode.enemyName || '废土敌对目标'}」短兵相接，小队依托掩体掩护断后才强行突围。`);
    } else if (lootNodes.length) {
        beats.push(`在废墟深处连续翻出 ${lootNodes.length} 处尚有残留的补给点，逐一拆封打包带回。`);
    }
    if (survivorNode) {
        beats.push(`返程前还留意到陌生幸存者「${survivorNode.survivorName || '过路人'}」留下的活动痕迹，已记下坐标供日后留意。`);
    }
    const hasCasualties = !casualtiesText.includes('无伤');
    beats.push(
        hasCasualties
            ? `最终小队带着伤员于第${day}天${slotName}撤回据点并完成清点。`
            : (succeeded
                ? `最终小队于第${day}天${slotName}平安返抵据点完成入库清点。`
                : `最终小队于第${day}天${slotName}突围撤回据点完成清点。`),
    );

    const details = cleanText(beats.join(''), 380);
    const impact = `收获：${lootText}｜人员：${casualtiesText}`;
    const summary = `【第${day}天 ${slotName}｜探险纪要】${overview}${details} ${impact}。`;

    return {
        id: `chr_exp_${expedition?.expId || `${day}_${destName}`}`,
        kind: 'expedition',
        day,
        slotName,
        title,
        overview,
        details,
        impact,
        summary,
        participants: names,
        location: destName,
        outcome: succeeded ? 'success' : 'rough',
        tags: ['小队代行', succeeded ? '顺利归队' : '遇险突围', casualtiesText.includes('无伤') ? '全员无伤' : '有伤亡'],
        source: 'delegated-expedition',
    };
}

// 为主角亲征返营编写包含「概要 + 沿途经过 + 收益变动」的完整探险纪要
export function formatLedExpeditionChronicle({
    expedition,
    outcome = null,
    squadNames = [],
    destName = '废土探索点',
    returnNote = '',
    storyLogs = [],
    lootText = '',
    day = 1,
    slotName = '白天',
} = {}) {
    const names = uniqueStrings(squadNames);
    const isDelegated = expedition?.mode === 'delegated'
        || (Array.isArray(expedition?.squad) && expedition.squad.length > 0 && !expedition.squad.includes('lead'));
    const who = names.length ? names.join('、') : (isDelegated ? '外派小队' : '主角');
    const countLabel = isDelegated
        ? (names.length <= 1 ? '单人外派代行' : `外派小队共${names.length}人`)
        : (names.length <= 1 ? '单人亲征' : `主角带队共${names.length}人`);
    const chronicleKindLabel = isDelegated ? '外派纪要' : '亲征纪要';
    const resolvedOutcome = outcome === 'retreated' || outcome === 'failed' || outcome === 'returned'
        ? outcome
        : (expedition?.outcome === 'retreated' || expedition?.outcome === 'failed' ? expedition.outcome : 'returned');
    const title = `第${day}天·${destName}${chronicleKindLabel}`;

    let overview = '';
    if (resolvedOutcome === 'retreated') {
        overview = returnNote
            ? `${who}（${countLabel}）中止对「${destName}」的探险并紧急撤回营地：${cleanText(returnNote, 90)}`
            : `${who}（${countLabel}）中止对「${destName}」的探险，紧急撤回营地整顿（士气 -3）。`;
    } else if (resolvedOutcome === 'failed') {
        overview = returnNote
            ? `${who}（${countLabel}）前往「${destName}」探险受挫折返：${cleanText(returnNote, 90)}`
            : `${who}（${countLabel}）前往「${destName}」探险受挫，被迫折返据点休整。`;
    } else {
        overview = returnNote
            ? `${who}（${countLabel}）前往「${destName}」实地探险并返营：${cleanText(returnNote, 90)}`
            : `${who}（${countLabel}）完成对「${destName}」的实地探险，清点沿途所得后安全返回据点。`;
    }

    const logBeats = (Array.isArray(storyLogs) ? storyLogs : [])
        .map((line) => cleanText(line, 110))
        .filter(Boolean);
    const detailParts = [];
    if (logBeats.length) {
        detailParts.push(logBeats.map((b, idx) => `（阶段${idx + 1}）${b}`).join(' '));
    } else if (returnNote) {
        detailParts.push(`本次实地探查围绕「${destName}」展开，${cleanText(returnNote, 200)}。`);
    } else if (resolvedOutcome === 'retreated') {
        detailParts.push(`${who}在「${destName}」研判局势后决定放弃继续深入，沿原路紧急撤回营地整顿。`);
    } else if (resolvedOutcome === 'failed') {
        detailParts.push(`${who}在「${destName}」遭遇险情被迫中止推进，勉强脱身折返营地。`);
    } else {
        detailParts.push(`${who}深入「${destName}」逐片排查废墟并收拢可用物资，在天色转暗前按原路安全撤回据点。`);
    }
    const details = cleanText(detailParts.join(' '), 400);
    let impact = '';
    let outcomeTag = '安全返营';
    if (resolvedOutcome === 'retreated') {
        impact = lootText ? `带回物资：${lootText}｜状态：中途紧急撤回（士气 -3）` : '状态：中途紧急撤回（士气 -3）';
        outcomeTag = '紧急撤回';
    } else if (resolvedOutcome === 'failed') {
        impact = lootText ? `带回物资：${lootText}｜状态：探险受挫折返` : '状态：探险受挫折返';
        outcomeTag = '受挫折返';
    } else {
        impact = lootText ? `带回物资：${lootText}｜状态：安全返营` : '状态：探查完毕安全返营';
    }
    const summary = `【第${day}天 ${slotName}｜${chronicleKindLabel}】${overview}${lootText || resolvedOutcome !== 'returned' ? `（${impact}）` : ''}`;

    return {
        id: `chr_exp_${expedition?.expId || `${day}_${destName}`}`,
        kind: 'expedition',
        day,
        slotName,
        title,
        overview,
        details,
        impact,
        summary,
        participants: names,
        location: destName,
        outcome: resolvedOutcome,
        tags: ['主角亲征', names.length <= 1 ? '独行' : `${names.length}人小队`, outcomeTag],
        source: 'led-expedition',
    };
}

// 只读提取数据库 ACU 纪要/总结表条目（用于与生存账本纪要联合召回）
export function extractAcuChroniclesFromTables(tableData) {
    if (!tableData || typeof tableData !== 'object') return [];
    const results = [];
    const sheetNameRe = /纪要|总结|摘要|大纲|大事记|经历|chronicle|summary|outline/i;

    for (const [key, sheet] of Object.entries(tableData)) {
        if (!key.startsWith('sheet_') || !sheet || typeof sheet !== 'object') continue;
        const name = String(sheet.name || '');
        if (!sheetNameRe.test(name)) continue;
        const content = Array.isArray(sheet.content) ? sheet.content : [];
        if (content.length <= 1) continue;
        const headers = Array.isArray(content[0]) ? content[0].map((h) => String(h ?? '').trim()) : [];
        for (let r = 1; r < content.length; r += 1) {
            const row = content[r];
            if (!Array.isArray(row)) continue;
            let preferredOverview = '';
            let inferredLocation = '';
            const cells = row
                .slice(1) // 跳过 ACU 第 0 列 rowId
                .map((cell, idx) => {
                    const val = cleanText(cell, 160);
                    if (!val) return '';
                    const h = headers[idx + 1] || '';
                    if (!preferredOverview && /概要|概览|摘要|事件|纪要|标题|经过/i.test(h)) {
                        preferredOverview = val;
                    }
                    if (!inferredLocation && /地点|位置|场景|区域/i.test(h)) {
                        inferredLocation = cleanText(val, 64);
                    }
                    return h ? `${h}:${val}` : val;
                })
                .filter(Boolean);
            if (!cells.length) continue;
            const joined = cleanText(cells.join('｜'), 340);
            const parsedDay = parseDayFromText(joined);
            results.push({
                id: `acu_${key}_r${r}`,
                kind: 'acu-summary',
                day: parsedDay,
                slotName: '',
                title: `${name}#${r}`,
                overview: cleanText(preferredOverview || cells[0] || joined, 160),
                details: joined,
                impact: '',
                summary: joined,
                participants: [],
                location: inferredLocation,
                outcome: '',
                tags: ['数据库纪要'],
                source: 'acu-table',
            });
        }
    }
    return results;
}

// 统一混合记忆召回入口（向后兼容旧 recallChroniclesForNpc 参数，升级为 BM25F + 同义词槽 + 显著度配额 + 指代补全）
export function recallChroniclesForNpc({
    mode = 'npc',
    queryText = '',
    recentTurns = [],
    target = null,
    nearby = [],
    locationHint = '',
    state = null,
    config = null,
    stateChronicles = [],
    acuTableData = null,
    identity = config,
    allowedEntityNames = null,
    limit = 6,
    minMainScore = 1.65,
} = {}) {
    const leadName = state?.survivors?.byId?.lead?.name || state?.protagonist?.name;
    const user = String(identity?.tavernUserName || '').trim();
    const keep = entry => {
        if (!leadName || !user || user === leadName || !identity?.tavernUserBio) return true;
        const description = [entry?.title, entry?.overview, entry?.details, entry?.summary].join(' ');
        return !description.includes(user) || !isSurvivalGhostRecord({ name: user, description }, { ...identity, leadName });
    };
    const acuRecords = extractAcuChroniclesFromTables(acuTableData).filter(keep);
    const ledger = Array.isArray(stateChronicles) && stateChronicles.length
        ? stateChronicles : (Array.isArray(state?.chronicles) ? state.chronicles : []);
    return recallCampMemories({
        mode,
        queryText,
        recentTurns,
        target,
        nearby,
        locationHint,
        state,
        config,
        stateChronicles: ledger.filter(keep),
        acuRecords,
        allowedEntityNames,
        limit,
        minMainScore,
    });
}

export function applyChronicleAddOp(state, op, ctx = {}) {
    const rec = appendChronicleEntry(state, {
        id: op.chronicleId,
        kind: op.kind || 'note',
        day: state.clock?.day || 1,
        slotName: state.clock?.slotName || '',
        title: op.title,
        overview: op.overview || '',
        details: op.details || '',
        impact: op.impact || '',
        summary: op.summary,
        participants: op.participants || [],
        location: op.location || '',
        outcome: op.outcome || '',
        tags: op.tags || [],
        turnId: ctx.turnId || null,
        ordinal: ctx.ordinal ?? null,
        source: 'op',
    });
    if (!rec) return { ok: false, reason: 'invalid-chronicle', message: '纪要内容为空' };
    return { ok: true, chronicle: rec };
}

// 正文只补充本层返营结算已经写入的亲征条目；不能单靠标签造出一条账本记录。
export function enrichReturnedExpedition(state, returned, tags) {
    if (!returned) return;
    const record = state.chronicles.find(c => c.id === returned.id && c.source === 'led-expedition');
    const parts = tags.find(tag => /探险|亲征|搜刮|外出/.test(tag.parts[0]))?.parts;
    if (!record || !parts) return;
    const [title, overview, details, ...impact] = parts;
    appendChronicleEntry(state, { id: record.id, title, overview, details, impact: impact.join('｜') });
}
