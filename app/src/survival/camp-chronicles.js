// 营地纪要记录与 NPC 对话召回纯函数引擎：
// - 统一管理小队代行探险纪要、主角亲征探险纪要、NPC 互动纪要、特殊事件与 NPC 自主处置纪要；
// - 每条纪要均包含结构化「概要（overview）」「经过详情（details）」「结果变动（impact）」「参与人与标签（participants/tags）」，
//   同时保留兼容字段 summary 供旧逻辑与联合召回使用；
// - 支持同时从回合重放账本（state.chronicles）与数据库 ACU 纪要表（exportTableAsJson）召回相关条目；
// - 严禁导入 visual / host / core。

function cleanText(text, maxLen = 320) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function uniqueStrings(list) {
    return Array.from(new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean)));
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

    const id = cleanText(entry?.id || entry?.chronicleId, 96)
        || `chr_${entry?.day || state.clock?.day || 1}_${state.chronicles.length + 1}`;
    const existing = state.chronicles.find((c) => c.id === id);
    if (existing) {
        if (title) existing.title = title;
        if (overview) existing.overview = overview;
        if (details) existing.details = details;
        if (impact) existing.impact = impact;
        if (summary) existing.summary = summary;
        if (entry?.participants) existing.participants = uniqueStrings([...(existing.participants || []), ...entry.participants]);
        if (entry?.tags) existing.tags = uniqueStrings([...(existing.tags || []), ...entry.tags]);
        return existing;
    }

    const record = {
        id,
        kind: cleanText(entry?.kind || 'note', 32) || 'note', // 'expedition' | 'interaction' | 'event' | 'note'
        day: Number(entry?.day) || state.clock?.day || 1,
        slotName: cleanText(entry?.slotName || state.clock?.slotName || '', 16),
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
    state.chronicles.push(record);
    if (state.chronicles.length > 80) {
        state.chronicles = state.chronicles.slice(-80);
    }
    return record;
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
    beats.push(`最终小队于第${day}天${slotName}平安返抵据点完成入库清点。`);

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
    squadNames = [],
    destName = '废土探索点',
    returnNote = '',
    storyLogs = [],
    lootText = '',
    day = 1,
    slotName = '白天',
} = {}) {
    const names = uniqueStrings(squadNames);
    const who = names.length ? names.join('、') : '主角';
    const countLabel = names.length <= 1 ? '单人亲征' : `主角带队共${names.length}人`;
    const title = `第${day}天·${destName}亲征纪要`;

    const overview = returnNote
        ? `${who}（${countLabel}）前往「${destName}」实地探险并返营：${cleanText(returnNote, 90)}`
        : `${who}（${countLabel}）完成对「${destName}」的实地探险，清点沿途所得后安全返回据点。`;

    const logBeats = (Array.isArray(storyLogs) ? storyLogs : [])
        .map((line) => cleanText(line, 110))
        .filter(Boolean);
    const detailParts = [];
    if (logBeats.length) {
        detailParts.push(logBeats.map((b, idx) => `（阶段${idx + 1}）${b}`).join(' '));
    } else if (returnNote) {
        detailParts.push(`本次实地探查围绕「${destName}」展开，${cleanText(returnNote, 200)}。`);
    } else {
        detailParts.push(`${who}深入「${destName}」逐片排查废墟并收拢可用物资，在天色转暗前按原路安全撤回据点。`);
    }
    const details = cleanText(detailParts.join(' '), 400);
    const impact = lootText ? `带回物资：${lootText}｜状态：安全返营` : '状态：探查完毕安全返营';
    const summary = `【第${day}天 ${slotName}｜亲征纪要】${overview}${lootText ? `（${impact}）` : ''}`;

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
        outcome: 'returned',
        tags: ['主角亲征', names.length <= 1 ? '独行' : `${names.length}人小队`, '安全返营'],
        source: 'led-expedition',
    };
}

// 为 NPC 深入互动 / 私聊编写包含「概要 + 交流经过 + 关系变动」的纪要
export function formatInteractionChronicle({
    targetName = '',
    nearbyNames = [],
    locationLabel = '营地',
    day = 1,
    slotName = '白天',
    topic = '',
    outcomeSummary = '',
    impactText = '',
    turnId = null,
    ordinal = null,
} = {}) {
    const participants = uniqueStrings([targetName, ...(Array.isArray(nearbyNames) ? nearbyNames : [])]);
    const who = participants.join('、') || '营地同伴';
    const title = `第${day}天·与${targetName || '同伴'}营地互动`;
    const overview = topic
        ? `在${locationLabel}与${who}围绕「${cleanText(topic, 54)}」展开深入交流。`
        : `在${locationLabel}与${who}进行了一次营地交谈与近况交流。`;
    const details = cleanText(outcomeSummary || '双方交换了彼此对据点现状与近期遭遇的看法。', 340);
    const impact = cleanText(impactText || '关系与近况已记入营地档案', 140);
    const summary = `【第${day}天 ${slotName}｜互动纪要】${overview}${details}`;
    return {
        id: turnId ? `chr_turn_${turnId}` : `chr_int_${day}_${targetName}_${ordinal || 0}`,
        kind: 'interaction',
        day,
        slotName,
        title,
        overview,
        details,
        impact,
        summary,
        participants,
        location: locationLabel,
        outcome: 'recorded',
        tags: ['营地互动', ...(nearbyNames.length ? ['多人同场'] : [])],
        turnId,
        ordinal,
        source: 'npc-interaction',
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
            const cells = row
                .slice(1) // 跳过 ACU 第 0 列 rowId
                .map((cell, idx) => {
                    const val = cleanText(cell, 160);
                    if (!val) return '';
                    const h = headers[idx + 1] || '';
                    return h ? `${h}:${val}` : val;
                })
                .filter(Boolean);
            if (!cells.length) continue;
            const joined = cleanText(cells.join('｜'), 300);
            results.push({
                id: `acu_${key}_r${r}`,
                kind: 'acu-summary',
                day: 0,
                slotName: '',
                title: `${name}#${r}`,
                overview: cleanText(cells[0] || joined, 160),
                details: joined,
                impact: '',
                summary: joined,
                participants: [],
                location: '',
                outcome: '',
                tags: ['数据库纪要'],
                source: 'acu-table',
            });
        }
    }
    return results;
}

// 与 NPC 对话前执行纪要召回（优先命中对话主角、附近在场角色，再补充近期探险、同伴自主处置与营地大事纪要）
export function recallChroniclesForNpc({
    target = null,
    nearby = [],
    stateChronicles = [],
    acuTableData = null,
    limit = 5,
} = {}) {
    const targetName = cleanText(target?.name || target?.id || '', 40);
    const nearbyNames = uniqueStrings((Array.isArray(nearby) ? nearby : []).map((s) => s?.name || s?.id || ''));
    const all = [
        ...(Array.isArray(stateChronicles) ? stateChronicles : []),
        ...extractAcuChroniclesFromTables(acuTableData),
    ];
    if (!all.length) {
        return { entries: [], promptBlock: '' };
    }

    const seenText = new Set();
    const scored = [];
    for (let idx = 0; idx < all.length; idx += 1) {
        const item = all[idx];
        const summary = cleanText(item?.overview || item?.summary || item?.title || '', 260);
        if (!summary) continue;
        const dedupKey = summary.slice(0, 72);
        if (seenText.has(dedupKey)) continue;
        seenText.add(dedupKey);

        const textHaystack = `${item.title || ''} ${item.overview || ''} ${item.details || ''} ${item.summary || ''} ${(item.participants || []).join(' ')}`;
        let score = 1;
        if (targetName && textHaystack.includes(targetName)) score += 12;
        for (const n of nearbyNames) {
            if (n && textHaystack.includes(n)) score += 5;
        }
        if (item.kind === 'expedition') score += 4;
        if (item.kind === 'event') score += 4;
        if (item.kind === 'interaction') score += 3;
        score += (idx / Math.max(1, all.length)) * 2.5;
        scored.push({ item, score, idx });
    }

    scored.sort((a, b) => b.score - a.score || b.idx - a.idx);
    const entries = scored.slice(0, Math.max(1, limit)).map((x) => x.item);
    const promptBlock = entries.length
        ? [
            '[相关纪要召回（对话时可自然提及这些过往经历，无需生硬复述）]',
            ...entries.map((e, i) => {
                const ov = cleanText(e.overview || e.summary || e.title, 140);
                const dt = e.details && e.details !== ov ? ` 经过：${cleanText(e.details, 140)}` : '';
                const imp = e.impact ? `（${cleanText(e.impact, 80)}）` : '';
                return `${i + 1}. 【${cleanText(e.title || '纪要', 40)}】概要：${ov}${dt}${imp}`;
            }),
        ].join('\n')
        : '';

    return { entries, promptBlock };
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

// 兼容 2~3 段旧格式 [surv:chronicle|标题|摘要] 与 4 段详版 [surv:chronicle|标题|概要|经过详情|结果变动]
export function applyBodyChronicleTags(state, tags, ctx = {}) {
    const applied = [];
    const mergeIntoId = typeof ctx?.mergeExpeditionChronicleId === 'string' ? ctx.mergeExpeditionChronicleId : '';
    let mergedOnce = false;
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'chronicle') continue;
        const parts = (tag.parts || []).map((p) => String(p || '').trim()).filter(Boolean);
        const title = cleanText(parts[0] || '营地纪要', 90);
        const overview = cleanText(parts[1] || title, 220);
        const details = parts.length >= 3 ? cleanText(parts[2], 380) : '';
        const impact = parts.length >= 4 ? cleanText(parts.slice(3).join('｜'), 180) : '';
        const summary = cleanText([overview, details, impact ? `变动：${impact}` : ''].filter(Boolean).join(' '), 400);
        const kind = /探险|亲征|搜刮|外出/.test(title)
            ? 'expedition'
            : (/事件|突发|火|渗漏|异响|求救|行商|电台|暗格/.test(title) ? 'event' : 'interaction');
        const useMergeId = mergeIntoId && !mergedOnce && kind === 'expedition';
        if (useMergeId) mergedOnce = true;
        const rec = appendChronicleEntry(state, {
            id: useMergeId ? mergeIntoId : `chr_tag_${ctx.turnId || 't'}_${tag.index}`,
            kind,
            day: state.clock?.day || 1,
            slotName: state.clock?.slotName || '',
            title,
            overview,
            details,
            impact,
            summary,
            turnId: ctx.turnId || null,
            ordinal: ctx.ordinal ?? null,
            source: 'body-tag',
        });
        if (rec) applied.push(rec);
    }
    return { applied };
}
