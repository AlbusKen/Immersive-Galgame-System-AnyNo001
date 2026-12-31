// 回合编排器（turn-composer）：
// 1. composeTurnInput：清洗玩家文本中的 <surv-turn> 注入、校验 ops、裁剪 brief <= 600 字、拼装程序块；
// 2. submitTurn：检查零层快照状态门禁（preparing / busy / recovery-required 一律禁止并给引导），
//    调用 AutoCardUpdaterAPI.submitZeroLayerInput，等待新 head 的 input 中出现同一 batchId 后才清除草稿；
//    取消、失败、切分支时保留草稿；同分支宿主 Enter 发送推进 head 时保留并顺延祖先未发布草稿。

import {
    BRIEF_MAX_CHARS,
    clampBrief,
    formatTurnBlock,
    generateBatchId,
    parseTurnBlock,
    stripSurvTurnTags,
} from './turn-journal/block.js';
import { validateOp, validateOps } from './turn-journal/ops-schema.js';
import { extractJournalLineage, hasBatchInTurns } from './turn-journal/lineage.js';
import { draftScopeKey } from './turn-journal/drafts-store.js';
import { SURVIVAL_FORMAT_INPUT_PROMPT } from './format-input-prompt.js';

export { BRIEF_MAX_CHARS };

export const ZERO_LAYER_SUBMIT_GUIDANCE = Object.freeze({
    preparing: '零层会话正在准备中，请稍候就绪后再提交。',
    busy: '当前已有回合正在生成，零层不排队，请等待本回合发布后再提交。',
    'recovery-required': '存在未保存的异常回合，请打开数据库面板点击「确认放弃未保存回合」后再继续。',
});

export function normalizeTurnPrompts(list) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const out = [];
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id || '').trim();
        const content = String(item.content || '').trim();
        if (!id || !content) continue;
        const position = item.position === 'depth' || item.position === 'input' ? item.position : 'system';
        const entry = {
            id,
            content,
            position,
        };
        if (position === 'depth') {
            entry.depth = Math.max(0, Number(item.depth) || 0);
        }
        if (position !== 'input' && (item.role === 'system' || item.role === 'user' || item.role === 'assistant')) {
            entry.role = item.role;
        }
        out.push(entry);
    }
    return out;
}

export function mergeTurnPrompts(primaryList = [], secondaryList = []) {
    const primary = normalizeTurnPrompts(primaryList);
    const secondary = normalizeTurnPrompts(secondaryList);
    if (primary.length === 0) return secondary;
    if (secondary.length === 0) return primary;
    const seen = new Set(primary.map((item) => item.id));
    const merged = primary.slice();
    for (const item of secondary) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
    }
    return merged;
}

// 压缩合并冗余待同步草稿（防止 40+ 条零碎点击撑爆单轮 <surv-turn> JSON，同时严格保留因果顺序与重放等价性）
export function compactPendingDraftOps(rawOps = []) {
    const ops = Array.isArray(rawOps) ? rawOps.filter((o) => o && typeof o === 'object') : [];
    if (ops.length === 0) return [];

    // 预扫描：记录本批内已结案/忽略/过期的事件与已结束战斗，便于无损瘦身冗余大文本与未选候选卡
    const resolvedEvents = new Map(); // eventId -> { kind: 'resolve'|'ignore', choiceId }
    const pickedCombatIds = new Set();
    let maxEventDay = 0;
    for (const op of ops) {
        if (op.op === 'event-spawn' && Number(op.day) > maxEventDay) {
            maxEventDay = Number(op.day);
        } else if (op.op === 'event-resolve' && op.eventId) {
            resolvedEvents.set(String(op.eventId), { kind: 'resolve', choiceId: String(op.choiceId || '') });
        } else if (op.op === 'event-ignore' && op.eventId) {
            resolvedEvents.set(String(op.eventId), { kind: 'ignore', choiceId: '' });
        } else if (op.op === 'combat-report' && op.combatId) {
            pickedCombatIds.add(String(op.combatId));
        } else if (op.op === 'combat-panel' && op.table === 'ledger' && Array.isArray(op.entries)) {
            for (const entry of op.entries) {
                if (entry?.type === 'loot' && entry?.payload?.combatId) {
                    pickedCombatIds.add(String(entry.payload.combatId));
                }
            }
        }
    }

    // 识别同一地块内未跨时钟即被取消的 build-start + build-cancel 空转对
    const skipIndices = new Set();
    for (let i = 0; i < ops.length; i += 1) {
        const op = ops[i];
        if (op.op !== 'build-start' || !op.lotId) continue;
        const lotId = String(op.lotId);
        const deadAssigns = [];
        for (let j = i + 1; j < ops.length; j += 1) {
            const next = ops[j];
            if (next.op === 'clock' || (next.op === 'clock-speed' && next.advanceToMilestone)) break;
            if (next.op === 'build-start' && String(next.lotId || '') === lotId) break;
            if (next.op === 'assign' && next.post === `build:${lotId}`) {
                deadAssigns.push(j);
                continue;
            }
            if (next.op === 'build-cancel' && String(next.lotId || '') === lotId) {
                skipIndices.add(i);
                skipIndices.add(j);
                for (const ai of deadAssigns) skipIndices.add(ai);
                break;
            }
        }
    }

    const slimSettledEventSpawn = (op) => {
        // 同批忽略或结案也要重放派发时的关联与次数，不能清空选项或丢掉关联编号。
        if (op.continuation === true) return op;
        const resInfo = op.eventId ? resolvedEvents.get(String(op.eventId)) : null;
        const isExpiredInBatch = !resInfo && maxEventDay > 0 && Number(op.day) > 0 && Number(op.day) <= maxEventDay - 3;
        if (!resInfo && !isExpiredInBatch) return op;
        const next = { ...op };
        delete next.storyLead;
        delete next.memoryHook;
        if (resInfo?.kind === 'resolve') {
            delete next.onIgnore;
            if (Array.isArray(next.choices)) {
                const kept = next.choices.filter((c) => c && String(c.id || '') === resInfo.choiceId);
                const list = kept.length ? kept : next.choices.slice(0, 1);
                next.choices = list.map((c) => ({
                    ...c,
                    desc: '',
                    ...(c.outcomeText ? { outcomeText: String(c.outcomeText).slice(0, 80) } : {}),
                }));
            }
        } else {
            next.choices = [];
        }
        return next;
    };

    const slimCombatPanelOp = (op) => {
        if (op.op !== 'combat-panel' || op.table !== 'ledger' || !Array.isArray(op.entries)) return op;
        let changed = false;
        const nextEntries = op.entries.map((entry) => {
            if (!entry || typeof entry !== 'object') return entry;
            if (entry.type === 'offer' && entry.payload?.combatId && pickedCombatIds.has(String(entry.payload.combatId))) {
                changed = true;
                const p = entry.payload;
                return {
                    ...entry,
                    payload: {
                        combatId: p.combatId,
                        randomKey: p.randomKey,
                        tier: p.tier,
                        exp: p.exp,
                        reveal: p.reveal,
                        slots: Array.isArray(p.slots)
                            ? p.slots.map((s) => ({ index: s?.index, kind: s?.kind, rarity: s?.rarity, name: s?.name }))
                            : [],
                        reserve: [],
                    },
                };
            }
            if (entry.type === 'loot' && entry.payload?.slot && Array.isArray(entry.payload.slot.choices)) {
                changed = true;
                const nextSlot = { ...entry.payload.slot };
                delete nextSlot.choices;
                return {
                    ...entry,
                    payload: {
                        ...entry.payload,
                        slot: nextSlot,
                    },
                };
            }
            return entry;
        });
        return changed ? { ...op, entries: nextEntries } : op;
    };

    const out = [];
    const seenChronicleIds = new Set();
    for (let i = 0; i < ops.length; i += 1) {
        if (skipIndices.has(i)) continue;
        let op = ops[i];
        if (op.op === 'event-spawn') op = slimSettledEventSpawn(op);
        else if (op.op === 'combat-panel') op = slimCombatPanelOp(op);

        // 1. 同一成员连续无间隙重复 assign：只保留最后一条
        if (op.op === 'assign' && out.length > 0 && out[out.length - 1].op === 'assign'
            && out[out.length - 1].survivorId === op.survivorId) {
            out[out.length - 1] = op;
            continue;
        }
        // 2. 连续 clock 推进（未夹杂其他有副作用操作时）合并到单条 <= 4 段
        if (op.op === 'clock' && out.length > 0 && out[out.length - 1].op === 'clock') {
            const prevAdv = Number(out[out.length - 1].advance) || 0;
            const curAdv = Number(op.advance) || 0;
            if (prevAdv > 0 && curAdv > 0 && prevAdv + curAdv <= 4) {
                out[out.length - 1] = { ...out[out.length - 1], advance: prevAdv + curAdv };
                continue;
            }
        }
        // 3. 连续非里程碑 clock-speed 只保留最后一条
        if (op.op === 'clock-speed' && !op.advanceToMilestone
            && out.length > 0 && out[out.length - 1].op === 'clock-speed' && !out[out.length - 1].advanceToMilestone) {
            out[out.length - 1] = op;
            continue;
        }
        // 4. 连续切换 edict 或同 billId 的 bill-set 只保留最终状态
        if (op.op === 'edict' && out.length > 0 && out[out.length - 1].op === 'edict') {
            out[out.length - 1] = op;
            continue;
        }
        if (op.op === 'bill-set' && out.length > 0 && out[out.length - 1].op === 'bill-set'
            && out[out.length - 1].billId === op.billId) {
            out[out.length - 1] = op;
            continue;
        }
        // 5. 同 chronicleId 去重
        if (op.op === 'chronicle-add' && op.chronicleId) {
            if (seenChronicleIds.has(op.chronicleId)) continue;
            seenChronicleIds.add(op.chronicleId);
        }
        out.push(op);
    }
    return out;
}

export function composeTurnInput({ playerText = '', ops = [], brief = '', batchId = null } = {}) {
    const cleanPlayer = stripSurvTurnTags(playerText);
    const checked = validateOps(ops);
    if (!checked.ok) {
        return {
            ok: false,
            reason: checked.rejected[0]?.reason || 'invalid-ops',
            rejected: checked.rejected,
            message: checked.rejected[0]?.message || '存在非法 op，已拒绝拼装。',
        };
    }

    // 只标记待写入的新开局，校验结果是副本，不修改原草稿和历史解析器。
    const start = checked.valid.find(op => op.op === 'start');
    if (start) start.injuryCare = true;
    const briefInfo = clampBrief(brief, BRIEF_MAX_CHARS);
    const hasProgramPayload = checked.valid.length > 0 || briefInfo.text.length > 0;
    if (!cleanPlayer && !hasProgramPayload) {
        return {
            ok: false,
            reason: 'empty-turn-input',
            message: '玩家输入与待提交操作均为空。',
        };
    }

    if (!hasProgramPayload) {
        return {
            ok: true,
            input: cleanPlayer,
            playerText: cleanPlayer,
            batchId: null,
            ops: [],
            brief: '',
            briefTruncated: false,
            hasBlock: false,
        };
    }

    const finalBatchId = String(batchId || '').trim() || generateBatchId();
    const formatted = formatTurnBlock({
        batchId: finalBatchId,
        ops: checked.valid,
        brief: briefInfo.text,
    });
    if (!formatted.ok) return formatted;

    const input = cleanPlayer ? `${cleanPlayer}\n${formatted.block}` : formatted.block;
    return {
        ok: true,
        input,
        playerText: cleanPlayer,
        batchId: formatted.batchId,
        ops: checked.valid,
        brief: formatted.brief,
        briefTruncated: Boolean(briefInfo.truncated || formatted.briefTruncated),
        hasBlock: true,
        block: formatted.block,
    };
}

// 发模前用户输入投影：供零层 registerZeroLayerPromptInputTransform 调用，
// 剥离给程序重放用的 ops 机器指令数组，仅向 LLM 保留玩家正文与中文 brief 摘要（不篡改持久化原文）。
export function projectSurvivalPromptInput(rawInput = '') {
    const text = String(rawInput ?? '');
    if (!text || !/<surv-turn\b/i.test(text)) return text;
    const cleanPlayer = stripSurvTurnTags(text);
    const parsed = parseTurnBlock(text);
    const brief = parsed?.ok && typeof parsed.brief === 'string' ? parsed.brief.trim() : '';
    if (cleanPlayer && brief) {
        return `${cleanPlayer}\n\n【营地程序摘要】\n${brief}`;
    }
    if (brief) {
        return `【营地程序摘要】\n${brief}`;
    }
    if (cleanPlayer) {
        return cleanPlayer;
    }
    return parsed?.ok ? '【营地程序摘要】\n（已完成营地程序同步）' : text;
}

// 收集同会话同分支下尚未发布到血统中的所有草稿（兼容宿主 Enter 顺延，严格隔离其他分支）
export async function collectPendingDraftsForSnapshot(draftsStore, snapshot) {
    if (!draftsStore || !snapshot || snapshot.ok !== true) {
        return { ok: false, reason: 'snapshot-unavailable', scopes: [], items: [], batchId: null };
    }
    const { sessionId, branchId, headTurnId, turns = [] } = snapshot;
    const ancestorOrder = new Map([['root', 0]]);
    // 复用祖先排序遍历，只解析可能包含开局或升级标记的程序块。
    // 营地视图只提供读接口，不把升级指令当成玩家草稿，也不改变草稿序号。
    let needsCare = typeof draftsStore.ensureBatchId === 'function' ? undefined : false;
    for (let i = 0; i < turns.length; i += 1) {
        const t = turns[i];
        if (t && t.turnId) ancestorOrder.set(String(t.turnId), i + 1);
        if (needsCare === false) continue;
        if (!t?.input || (needsCare ? !/"injury-care"|"injuryCare"/.test(t.input) : !t.input.includes('"start"'))) continue;
        const block = parseTurnBlock(t.input);
        if (!block.ok) continue;
        for (const op of block.ops) {
            if (needsCare === undefined && op?.op === 'start' && validateOp(op).ok) needsCare = !op.injuryCare;
            if (needsCare && (op?.op === 'injury-care' || op?.injuryCare === true) && validateOp(op).ok) needsCare = false;
        }
    }

    const prefix = `${sessionId}|${branchId}|`;
    const allKeys = await draftsStore.listScopes();
    // IndexedDB getAllKeys() 按 UUID 字典序返回，必须严格按血统回合先后顺序（root -> turn[0] -> ... -> head）排序，
    // 否则较晚回合的草稿会排到较早回合之前，造成跨日重放资源不足、事件/威胁/访客 ID 错位与大规模同步回档！
    const orderedKeys = allKeys
        .filter((key) => {
            if (!key.startsWith(prefix)) return false;
            const rawHead = key.slice(prefix.length);
            return ancestorOrder.has(rawHead);
        })
        .sort((a, b) => {
            const rankA = ancestorOrder.get(a.slice(prefix.length)) ?? Number.MAX_SAFE_INTEGER;
            const rankB = ancestorOrder.get(b.slice(prefix.length)) ?? Number.MAX_SAFE_INTEGER;
            return rankA - rankB;
        });

        const matchedScopes = [];
        // 仅投影到本次提交，既不写入草稿库，也不参与草稿回执清理。
        const items = needsCare ? [{ op: { v: 1, op: 'injury-care' } }] : [];
        const itemsByScopeKey = new Map();
        let reusableBatchId = null;

        for (const key of orderedKeys) {
            const rawHead = key.slice(prefix.length);
            const scope = { sessionId, branchId, headTurnId: rawHead === 'root' ? null : rawHead };
            const loaded = await draftsStore.load(scope);
            if (!loaded.ok || !loaded.draft) continue;
            const draft = loaded.draft;
            // 如果该草稿批次已被发布到血统里，说明是残留草稿，忽略（并可顺便清理）
            if (draft.batchId && hasBatchInTurns(turns, draft.batchId)) {
                continue;
            }
            if (draft.items.length === 0 && !draft.batchId) continue;
            matchedScopes.push(scope);
            if (!reusableBatchId && draft.batchId) reusableBatchId = draft.batchId;
            const scopeIds = new Set();
            for (const item of draft.items) {
                items.push(item);
                if (item?.id) scopeIds.add(item.id);
            }
            itemsByScopeKey.set(key, scopeIds);
        }

        return {
            ok: true,
            currentScope: { sessionId, branchId, headTurnId: headTurnId ?? null },
            currentKey: draftScopeKey({ sessionId, branchId, headTurnId: headTurnId ?? null }),
            scopes: matchedScopes,
            items,
            itemsByScopeKey,
            batchId: reusableBatchId,
        };
}

export function createTurnComposer({
    logicalSource,
    draftsStore,
    submitZeroLayerInput,
    submitZeroLayerConcurrent = null,
    recoverZeroLayer = null,
    getBrief = null,
    getChatEpoch = null,
    onBeforeSubmit = null,
    onAfterSubmit = null,
    pollIntervalMs = 500,
    defaultTimeoutMs = 300000,
} = {}) {
    let submitting = false;
    const fgQueue = [];
    const bgQueue = [];
    let draining = false;

    async function readGateSnapshot({ allowBusy = false } = {}) {
        if (!logicalSource || typeof logicalSource.read !== 'function') {
            return { ok: false, reason: 'logical-source-unavailable', guidance: '逻辑聊天源尚未就绪。', draftPreserved: true };
        }
        let snap = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            snap = await logicalSource.read({ force: true });
            if (snap && snap.ok === true) break;
            if (snap?.reason !== 'request-stale') break;
            // 并发 UI 刷新导致本次读快照被更新请求取代：先取最新缓存，或稍候重试一次
            const cached = typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null;
            if (cached && cached.ok === true) {
                snap = cached;
                break;
            }
            await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
        }
        if (!snap || snap.ok !== true) {
            return {
                ok: false,
                reason: snap?.reason || 'logical-source-read-failed',
                state: snap?.state || 'read-failed',
                guidance: snap?.modeDisabled
                    ? '当前聊天尚未启用零层模式，请先在数据库面板启用零层。'
                    : `无法读取零层快照（${snap?.reason || 'unknown'}），草稿已保留。`,
                draftPreserved: true,
            };
        }
        if (snap.status === 'recovery-required' && typeof recoverZeroLayer === 'function') {
            try {
                const rec = await recoverZeroLayer({ abandonUnpublished: true });
                if (rec && rec.ok !== false) {
                    const refreshed = await logicalSource.read({ force: true });
                    if (refreshed && refreshed.ok === true) {
                        snap = refreshed;
                    }
                }
            } catch { /* fall through to fail-closed guidance */ }
        }
        if (snap.status === 'recovery-required' || (!allowBusy && (snap.status === 'preparing' || snap.status === 'busy'))) {
            return {
                ok: false,
                reason: `zero-layer-${snap.status}`,
                status: snap.status,
                guidance: ZERO_LAYER_SUBMIT_GUIDANCE[snap.status],
                draftPreserved: true,
            };
        }
        if (snap.status !== 'published' && !(allowBusy && (snap.status === 'busy' || snap.status === 'preparing'))) {
            return {
                ok: false,
                reason: 'zero-layer-not-published',
                status: snap.status,
                guidance: `当前零层状态为 ${snap.status}，暂不可提交。`,
                draftPreserved: true,
            };
        }
        const lineage = extractJournalLineage(snap.turns || []);
        if (lineage.hasUnsupportedVersion) {
            return {
                ok: false,
                reason: 'unsupported-journal-version',
                guidance: '当前血统包含高于本版本支持的回合日志块/操作，已停写以防损坏。',
                draftPreserved: true,
            };
        }
        return { ok: true, snapshot: snap };
    }

    async function getPendingSummary(snapshotOverride = null) {
        const snap = snapshotOverride || (logicalSource?.getCached?.() || await logicalSource?.read?.());
        if (!snap || snap.ok !== true) {
            return { ok: false, count: 0, items: [], status: snap?.status || 'unavailable', reason: snap?.reason || 'not-ready' };
        }
        const collected = await collectPendingDraftsForSnapshot(draftsStore, snap);
        const items = collected.items.filter(item => item.op?.op !== 'injury-care');
        return {
            ok: true,
            count: items.length,
            items,
            batchId: collected.batchId,
            status: snap.status,
            sessionId: snap.sessionId,
            branchId: snap.branchId,
            headTurnId: snap.headTurnId,
            guidance: ZERO_LAYER_SUBMIT_GUIDANCE[snap.status] || '',
        };
    }

    async function waitForBatchPublish({ scope, batchId, hasBlock, timeoutMs }) {
        const deadline = Date.now() + Math.max(100, Number(timeoutMs) || defaultTimeoutMs);
        let sawBusy = false;
        let sawNonPublished = false;
        let resolved = false;

        return new Promise((resolve) => {
            let timer = null;
            let unsub = null;

            const finish = (outcome) => {
                if (resolved) return;
                resolved = true;
                if (timer != null) clearTimeout(timer);
                if (typeof unsub === 'function') {
                    try { unsub(); } catch { /* ignore */ }
                }
                resolve(outcome);
            };

            const checkOnce = async () => {
                if (resolved) return;
                const latest = await logicalSource.read({ force: true });
                if (resolved) return;

                if (latest && latest.ok === true) {
                    if (latest.sessionId !== scope.sessionId || latest.branchId !== scope.branchId) {
                        finish({ ok: false, reason: 'scope-changed', draftPreserved: true });
                        return;
                    }
                    if (latest.status === 'busy' || latest.status === 'preparing') {
                        sawBusy = true;
                        sawNonPublished = true;
                    } else if (latest.status === 'recovery-required') {
                        finish({
                            ok: false,
                            reason: 'zero-layer-recovery-required',
                            guidance: ZERO_LAYER_SUBMIT_GUIDANCE['recovery-required'],
                            draftPreserved: true,
                        });
                        return;
                    }

                    // 仅在零层已发布（published）后确认新 head 落盘；流式/preparing/busy 期间继续等待，避免提前消费半截剧情
                    const isPublished = !latest.status || latest.status === 'published';
                    if (isPublished && latest.headTurnId && latest.headTurnId !== scope.headTurnId) {
                        const headTurn = latest.turns.find((t) => t.turnId === latest.headTurnId)
                            || latest.turns[latest.turns.length - 1];
                        if (!hasBlock) {
                            finish({
                                ok: true,
                                batchId: null,
                                headTurnId: latest.headTurnId,
                                revision: latest.revision,
                                snapshot: latest,
                            });
                            return;
                        }
                        const parsed = parseTurnBlock(headTurn?.input ?? '');
                        if ((parsed.ok && parsed.hasBlock && parsed.batchId === batchId) || hasBatchInTurns(latest.turns, batchId)) {
                            finish({
                                ok: true,
                                batchId: (parsed.ok && parsed.hasBlock && parsed.batchId === batchId) ? batchId : null,
                                headTurnId: latest.headTurnId,
                                revision: latest.revision,
                                snapshot: latest,
                            });
                            return;
                        }
                        if (latest.status === 'published') {
                            finish({ ok: false, reason: 'turn-not-published', draftPreserved: true });
                            return;
                        }
                    } else if (sawBusy && latest.status === 'published') {
                        // 从 busy 回到 published 但 head 未推进 -> 被取消或失败
                        finish({ ok: false, reason: 'turn-cancelled-or-failed', draftPreserved: true });
                        return;
                    }
                } else if (latest && latest.state === 'scope-invalidated') {
                    // 等待重读稳定或超时
                    sawNonPublished = true;
                }

                if (Date.now() >= deadline) {
                    finish({
                        ok: false,
                        reason: sawNonPublished ? 'publish-timeout' : 'submit-no-progress-timeout',
                        draftPreserved: true,
                    });
                    return;
                }
                timer = setTimeout(checkOnce, Math.max(5, Number(pollIntervalMs) || 500));
                timer?.unref?.();
            };

            if (typeof logicalSource.subscribe === 'function') {
                unsub = logicalSource.subscribe((ev) => {
                    if (resolved) return;
                    if (ev && ev.kind === 'scope-invalidated') {
                        finish({ ok: false, reason: 'scope-invalidated', draftPreserved: true });
                        return;
                    }
                    void checkOnce();
                });
            }
            // submitZeroLayerInput 返回时新 head 可能已经同步发布，立即检查一次再进入轮询兜底
            void checkOnce();
        });
    }

    async function waitForGatePublished({ waitForIdle = false, idleWaitMs = 20000, allowBusy = false, shouldProceed = null } = {}) {
        const checkShouldProceed = () => {
            if (typeof shouldProceed !== 'function') return true;
            try { return Boolean(shouldProceed()); } catch { return true; }
        };
        if (!checkShouldProceed()) {
            return { ok: false, reason: 'cancelled-before-submit', draftPreserved: true };
        }
        let gate = await readGateSnapshot({ allowBusy });
        if (gate.ok || !waitForIdle) return gate;
        if (gate.reason !== 'zero-layer-busy' && gate.reason !== 'zero-layer-preparing') return gate;

        const deadline = Date.now() + Math.max(200, Number(idleWaitMs) || 20000);
        while (Date.now() < deadline) {
            if (!checkShouldProceed()) {
                return { ok: false, reason: 'cancelled-before-submit', draftPreserved: true };
            }
            await new Promise((resolve) => {
                let done = false;
                let unsub = null;
                let timer = null;
                const finish = () => {
                    if (done) return;
                    done = true;
                    if (timer != null) clearTimeout(timer);
                    if (typeof unsub === 'function') {
                        try { unsub(); } catch { /* ignore */ }
                    }
                    resolve();
                };
                if (typeof logicalSource?.subscribe === 'function') {
                    unsub = logicalSource.subscribe((ev) => {
                        if (!ev || ev.status === 'published' || ev.kind === 'scope-invalidated') {
                            finish();
                        }
                    });
                }
                timer = setTimeout(finish, Math.min(240, Math.max(40, Number(pollIntervalMs) || 120)));
                timer?.unref?.();
            });
            if (!checkShouldProceed()) {
                return { ok: false, reason: 'cancelled-before-submit', draftPreserved: true };
            }
            gate = await readGateSnapshot();
            if (gate.ok) return gate;
            if (gate.reason !== 'zero-layer-busy' && gate.reason !== 'zero-layer-preparing') return gate;
        }
        return gate;
    }

    async function executeSubmitTurn({
        chatEpoch,
        playerText = '',
        brief = '',
        extraOps = [],
        timeoutMs = defaultTimeoutMs,
        waitForIdle = false,
        idleWaitMs = 180000,
        concurrent = false,
        markerId = null,
        shouldProceed = null,
        previewOnly = undefined,
        turnPrompts = null,
        skipTableBackfill = undefined,
        signal = undefined,
        onPreview = undefined,
        dbAssist = undefined,
    } = {}) {
        if (typeof submitZeroLayerInput !== 'function' && !(concurrent && typeof submitZeroLayerConcurrent === 'function')) {
            return {
                ok: false,
                reason: 'submit-api-unavailable',
                guidance: '数据库 submitZeroLayerInput 接口不可用。',
                draftPreserved: true,
            };
        }

        if (!concurrent) submitting = true;
        try {
            const switched = () => chatEpoch !== getChatEpoch?.();
            const stale = { ok: false, reason: 'scope-changed', draftPreserved: true };
            if (switched()) return stale;
            const gate = await waitForGatePublished({
                waitForIdle: waitForIdle || concurrent,
                idleWaitMs,
                allowBusy: Boolean(concurrent),
                shouldProceed,
            });
            if (!gate.ok) return gate;
            if (switched()) return stale;

            const snap = gate.snapshot;
            const scope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId ?? null };
            const pending = await collectPendingDraftsForSnapshot(draftsStore, snap);
            const rawDraftOps = pending.ok ? pending.items.map((item) => item.op) : [];
            const allOps = compactPendingDraftOps([...rawDraftOps, ...(Array.isArray(extraOps) ? extraOps : [])]);
            // 普通提交已有业务操作时，让首条操作携带开局同款标记，保留原操作数及序号。
            // 没有业务操作仍用独立指令；不回写草稿。
            if (allOps.length > 1 && allOps[0].op === 'injury-care') {
                allOps.shift();
                allOps[0] = { ...allOps[0], injuryCare: true };
            }

            const resolvedBrief = brief || (typeof getBrief === 'function' ? String(await getBrief(snap, allOps) || '') : '');
            const hasProgramPayload = allOps.length > 0 || Boolean(String(resolvedBrief || '').trim());

            // 只要存在程序块内容，先在草稿库持久化固定 batchId（保证失败/取消重发同 batchId 幂等）
            let batchId = null;
            if (hasProgramPayload) {
                batchId = pending.batchId || generateBatchId();
                if (draftsStore && typeof draftsStore.ensureBatchId === 'function') {
                    const savedBatch = await draftsStore.ensureBatchId(scope, batchId);
                    if (!savedBatch.ok) return { ...savedBatch, draftPreserved: true };
                    batchId = savedBatch.batchId;
                }
            }

            const composed = composeTurnInput({
                playerText,
                ops: allOps,
                brief: resolvedBrief,
                batchId,
            });
            if (!composed.ok) return { ...composed, draftPreserved: true };

            if (switched()) return stale;
            const callerTurnPrompts = normalizeTurnPrompts(turnPrompts);
            let beforeTurnPrompts = [];
            if (typeof onBeforeSubmit === 'function') {
                try {
                    const beforeRes = await onBeforeSubmit({
                        playerText: composed.playerText,
                        input: composed.input,
                        snap,
                        allOps,
                        brief: resolvedBrief,
                        turnPrompts: callerTurnPrompts,
                    });
                    if (Array.isArray(beforeRes)) {
                        beforeTurnPrompts = normalizeTurnPrompts(beforeRes);
                    } else if (beforeRes && Array.isArray(beforeRes.turnPrompts)) {
                        beforeTurnPrompts = normalizeTurnPrompts(beforeRes.turnPrompts);
                    }
                } catch { /* 记忆召回等前置增强绝不阻断正常发送 */ }
            }
            if (switched()) return stale;
            const mergedTurnPrompts = mergeTurnPrompts(callerTurnPrompts, beforeTurnPrompts);
            mergedTurnPrompts.push(SURVIVAL_FORMAT_INPUT_PROMPT);

            // 调用数据库 submitZeroLayerConcurrent / submitZeroLayerInput（支持并发打标后原子回写）
            const resolvedMarkerId = markerId || (composed.batchId ? `igs_${composed.batchId}` : `igs_${Date.now()}`);
            const submitOptions = {
                concurrent: Boolean(concurrent),
                markerId: resolvedMarkerId,
                ...(previewOnly !== undefined ? { previewOnly: Boolean(previewOnly) } : {}),
                ...(skipTableBackfill !== undefined ? { skipTableBackfill: Boolean(skipTableBackfill) } : {}),
                turnPrompts: mergedTurnPrompts,
                ...(signal !== undefined ? { signal } : {}),
                ...(typeof onPreview === 'function' ? { onPreview } : {}),
                ...(dbAssist && typeof dbAssist === 'object' ? { dbAssist } : {}),
            };
            let submitRes;
            try {
                if (concurrent && typeof submitZeroLayerConcurrent === 'function') {
                    submitRes = await submitZeroLayerConcurrent(composed.input, submitOptions);
                } else {
                    submitRes = await submitZeroLayerInput(composed.input, submitOptions);
                }
            } catch (error) {
                return {
                    ok: false,
                    reason: error?.code || error?.reason || 'submit-failed',
                    message: String(error?.message || error || 'submitZeroLayerInput 调用失败。'),
                    draftPreserved: true,
                };
            }
            if (submitRes && submitRes.ok === false) {
                return {
                    ok: false,
                    reason: submitRes.error?.code || submitRes.reason || 'submit-rejected',
                    message: String(submitRes.error?.message || submitRes.message || '零层拒绝了本轮提交。'),
                    draftPreserved: true,
                };
            }
            if (previewOnly === true) {
                return {
                    ok: true,
                    previewOnly: true,
                    concurrent: Boolean(concurrent),
                    batchId: composed.batchId,
                    body: submitRes?.body ?? '',
                    sessionId: submitRes?.sessionId ?? snap.sessionId ?? null,
                    branchId: submitRes?.branchId ?? snap.branchId ?? null,
                    response: submitRes,
                    clearedDraft: false,
                };
            }

            // 若并发回写接口直接返回了已提交 turnId/headTurnId，立即可确认落盘；否则走订阅/轮询确认
            let waited = null;
            const resolvedReturnedTurnId = submitRes?.turnId || submitRes?.headTurnId || null;
            if (submitRes && submitRes.ok === true && (submitRes.committed === true || concurrent) && resolvedReturnedTurnId) {
                waited = {
                    ok: true,
                    batchId: composed.batchId,
                    headTurnId: resolvedReturnedTurnId,
                    revision: submitRes.revision ?? null,
                };
            } else {
                waited = await waitForBatchPublish({
                    scope,
                    batchId: composed.batchId,
                    hasBlock: composed.hasBlock,
                    timeoutMs,
                });
            }
            if (!waited.ok) {
                return waited;
            }

            // 确认已发布后，原子化只清除本次实际打包进 <surv-turn> 的草稿条目，并发期间新增营地操作无缝迁移到新 headTurnId！
            if (draftsStore) {
                const scopesToClear = new Map();
                scopesToClear.set(draftScopeKey(scope), scope);
                for (const s of pending.scopes || []) {
                    scopesToClear.set(draftScopeKey(s), s);
                }
                const submittedIdMap = pending.itemsByScopeKey instanceof Map ? pending.itemsByScopeKey : new Map();
                const nextScope = waited.headTurnId
                    ? { sessionId: scope.sessionId, branchId: scope.branchId, headTurnId: waited.headTurnId }
                    : null;
                if (typeof draftsStore.reconcilePublished === 'function') {
                    await draftsStore.reconcilePublished({
                        scopes: Array.from(scopesToClear.values()),
                        submittedIdMap,
                        nextScope,
                        fromHeadTurnId: scope.headTurnId || 'root',
                    });
                } else if (typeof draftsStore.clear === 'function') {
                    const concurrentSurvivors = [];
                    for (const [sKey, s] of scopesToClear.entries()) {
                        const submittedIds = submittedIdMap.get(sKey) || new Set();
                        if (typeof draftsStore.load === 'function') {
                            const latestDraft = await draftsStore.load(s);
                            const latestItems = latestDraft?.ok && Array.isArray(latestDraft.draft?.items)
                                ? latestDraft.draft.items
                                : [];
                            for (const item of latestItems) {
                                if (item && (!item.id || !submittedIds.has(item.id))) {
                                    concurrentSurvivors.push(item);
                                }
                            }
                        }
                        await draftsStore.clear(s);
                    }
                    if (concurrentSurvivors.length > 0 && nextScope && typeof draftsStore.enqueueOp === 'function') {
                        for (const survivorItem of concurrentSurvivors) {
                            await draftsStore.enqueueOp(nextScope, survivorItem.op, {
                                ...(survivorItem.meta && typeof survivorItem.meta === 'object' ? survivorItem.meta : {}),
                                carriedOverFrom: scope.headTurnId || 'root',
                            });
                        }
                    }
                }
            }

            return {
                ok: true,
                concurrent: Boolean(concurrent),
                batchId: composed.batchId,
                headTurnId: waited.headTurnId,
                revision: waited.revision,
                opsCount: allOps.length,
                briefTruncated: composed.briefTruncated,
                clearedDraft: true,
            };
        } finally {
            if (!concurrent) submitting = false;
            if (typeof onAfterSubmit === 'function') {
                try { await onAfterSubmit(); } catch { /* ignore */ }
            }
        }
    }

    async function drainQueue() {
        if (draining) return;
        draining = true;
        try {
            while (fgQueue.length > 0 || bgQueue.length > 0) {
                const entry = fgQueue.length > 0 ? fgQueue.shift() : bgQueue.shift();
                if (!entry) continue;
                try {
                    const res = await executeSubmitTurn(entry.opts);
                    entry.resolve(res);
                } catch (err) {
                    entry.resolve({
                        ok: false,
                        reason: 'submit-queue-exception',
                        message: String(err?.message || err),
                        draftPreserved: true,
                    });
                }
            }
        } finally {
            draining = false;
        }
    }

    async function submitTurn(opts = {}) {
        opts = { ...opts, chatEpoch: getChatEpoch?.() };
        const { queue = false, priority = 'foreground', concurrent = false } = opts || {};
        if (concurrent) {
            return executeSubmitTurn({ ...opts, concurrent: true, waitForIdle: true });
        }
        if (!queue) {
            if (submitting || draining) {
                return {
                    ok: false,
                    reason: 'turn-submit-in-flight',
                    guidance: '上一条提交正在处理中，请稍候。',
                    draftPreserved: true,
                };
            }
            return executeSubmitTurn(opts);
        }
        return new Promise((resolve) => {
            const lane = priority === 'background' ? bgQueue : fgQueue;
            lane.push({ opts, resolve });
            void drainQueue();
        });
    }

    function submitTurnQueued(opts = {}) {
        return submitTurn({
            queue: true,
            waitForIdle: true,
            idleWaitMs: 180000,
            priority: 'foreground',
            ...(opts && typeof opts === 'object' ? opts : {}),
        });
    }

    return {
        composeTurnInput,
        getPendingSummary,
        submitTurn,
        submitTurnQueued,
        isSubmitting: () => submitting || draining,
        getQueueStats: () => ({
            submitting: submitting || draining,
            foregroundPending: fgQueue.length,
            backgroundPending: bgQueue.length,
        }),
    };
}
