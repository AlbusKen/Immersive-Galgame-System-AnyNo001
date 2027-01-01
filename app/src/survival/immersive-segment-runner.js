// 营地事件与外出探险共用的多段沉浸运行器（纯逻辑，严禁导入 visual / host / core）。
// 状态机：
//   idle -> generating -> segment-ready -> viewing
//        -> (processing -> generating -> segment-ready ...)
//        -> resolved
// 异常分支：
//   - 任意生成失败或重载发现后台中断 -> failed（保留 lastError 与 retrySnapshot；绝不自动重发，仅显式 retry() 才重发）
//   - 快进缺标签时保留正文摘要供提交后自动结案；旧远征仍进入 force-resolve-pending
// 持久化：
//   - 使用全新键名 igs.survival.segmentRunner.v1:<sessionId>|<branchId>（旧营地运行器仅做数据迁移）
//   - 存储 JSON 损坏时返回结构化可诊断错误，不静默伪装为空状态，也不隐式覆盖损坏数据。

import { parseBodySurvivalTags, parseEventChoicesTag, prepareCompanionsForCommit, takeEventRecruits } from './turn-journal/replay.js';
import { recruitCampGate, visitorRecruitOp } from './survivor-engine.js';
import { eventCheckId } from './turn-journal/ops-schema.js';
import { runEventCheck } from './camp-skill-check.js';
import { buildEventCheckOutcomePrompt, fastForwardSummary, generateOutcomeCopy } from './camp-event-runner.js';
import { extractCombatStart } from '../scene/combat-directives.js';

export const SEGMENT_RUNNER_STORAGE_PREFIX = 'igs.survival.segmentRunner.v1:';
const LEGACY_CAMP_RUNNER_STORAGE_PREFIX = 'igs_surv_immersive_event_runner_v1:';

export const SEGMENT_RUNNER_KINDS = Object.freeze(['camp-event', 'expedition']);

export const SEGMENT_PHASES = Object.freeze({
    IDLE: 'idle',
    GENERATING: 'generating',
    SEGMENT_READY: 'segment-ready',
    VIEWING: 'viewing',
    PROCESSING: 'processing',
    FORCE_RESOLVE_PENDING: 'force-resolve-pending',
    RESOLVED: 'resolved',
    FAILED: 'failed',
});

const SETTLEMENT_TAG_KINDS = new Set(['res', 'favor', 'morale', 'clue', 'incident', 'chronicle', 'time']);

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function normalizeText(raw, maxLen = 320) {
    return String(raw == null ? '' : raw).trim().slice(0, maxLen);
}

function cloneTurnPrompts(turnPrompts) {
    if (!Array.isArray(turnPrompts)) return [];
    return structuredClone(turnPrompts);
}

function normalizeScopeInput(raw, fallbackSession = 'default', fallbackBranch = 'default') {
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) {
            return {
                sessionId: fallbackSession,
                branchId: fallbackBranch,
                scopeKey: `${fallbackSession}|${fallbackBranch}`,
            };
        }
        const sepIdx = trimmed.indexOf('|');
        if (sepIdx >= 0) {
            const s = trimmed.slice(0, sepIdx).trim() || fallbackSession;
            const b = trimmed.slice(sepIdx + 1).trim() || fallbackBranch;
            return { sessionId: s, branchId: b, scopeKey: `${s}|${b}` };
        }
        return { sessionId: trimmed, branchId: fallbackBranch, scopeKey: `${trimmed}|${fallbackBranch}` };
    }
    if (isPlainObject(raw)) {
        const s = String(raw.sessionId || fallbackSession).trim() || fallbackSession;
        const b = String(raw.branchId || fallbackBranch).trim() || fallbackBranch;
        return { sessionId: s, branchId: b, scopeKey: `${s}|${b}` };
    }
    return {
        sessionId: fallbackSession,
        branchId: fallbackBranch,
        scopeKey: `${fallbackSession}|${fallbackBranch}`,
    };
}

function makeDefaultMarkerId(kind, id, segmentIndex, suffix = '') {
    const safeKind = String(kind || 'seg').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeId = String(id || 'entity').replace(/[^a-zA-Z0-9_-]/g, '');
    return `seg_${safeKind}_${safeId}_${segmentIndex}${suffix ? `_${suffix}` : ''}`;
}

function buildAdvancePlayerText(option) {
    if (option?.actionText && String(option.actionText).trim()) {
        return String(option.actionText).trim();
    }
    const label = normalizeText(option?.label || '', 80);
    const desc = normalizeText(option?.desc || '', 180);
    if (label && desc) return `${label}：${desc}`;
    return label || desc || '继续推进';
}

// 解析单段正文尾部的结构化标签：
// - 结案标签：营地事件为 [surv:event-resolve|eventId|结果...]，探险为 [surv:exp-return|expId或目的地|返营简述]
// - 未结案标签：[surv:event-choices|标题|短标|advance::...|combat::...|settle::...|旧格式...]
function withLegacyCombat(choices, body) {
    if (choices.some(c => c?.type === 'combat')) return choices;
    const { start } = extractCombatStart(body);
    if (!start) return choices;
    const { encounter, enemies, allies, tier } = start;
    return [...choices, {
        id: 'legacy_combat', type: 'combat', label: '迎战', desc: encounter,
        encounter: { encounter, enemies, allies, tier },
    }];
}

// 悬念段和回执段都不能由模型直接结算。只在新生成的正文接入前收口，不改写历史楼层。
function eventStoryBody(body, outcomeEventId, deferResolution = false) {
    return body.replace(/(?:\[|【)(surv:[\w-]+|igs-fx:item|igs-combat:start)[|｜]([^\]】]*)(?:\]|】)/gi, (raw, name, args) => {
        const tag = name.toLowerCase();
        if (outcomeEventId && tag === 'surv:event-choices') return raw;
        if (!deferResolution && outcomeEventId && tag === 'surv:event-resolve' && args.split(/[|｜]/)[0].trim() === outcomeEventId) return raw;
        return '';
    });
}

export function parseSegmentOutcome(bodyText, { kind = null, id = '', title = '', allowCheck = true } = {}) {
    const tags = parseBodySurvivalTags(bodyText || '');
    const check = kind === 'camp-event' && allowCheck && tags.find(t => t.kind === 'event-check')?.parsed;
    if (check) {
        return {
            check, concluded: false, pendingResolution: null, title: '', badgeLabel: '',
            choices: [], settlementTags: [], diagnostics: [], hasChoicesTag: false,
        };
    }
    const diagnostics = [];
    const settlementTags = [];

    let lastChoicesTag = null;
    let lastEventResolveTag = null;
    let lastExpReturnTag = null;

    for (const tag of tags) {
        if (tag.kind === 'event-choices') lastChoicesTag = tag;
        else if (tag.kind === 'event-resolve') lastEventResolveTag = tag;
        else if (tag.kind === 'exp-return') lastExpReturnTag = tag;
        else if (SETTLEMENT_TAG_KINDS.has(tag.kind)) {
            settlementTags.push({
                kind: tag.kind,
                raw: tag.raw,
                parts: [...(tag.parts || [])],
            });
        }
    }

    let conclusionTag = null;
    if (kind === 'camp-event') {
        conclusionTag = lastEventResolveTag;
        if (!conclusionTag && lastExpReturnTag) {
            diagnostics.push({
                code: 'unexpected-conclusion-tag-kind',
                expected: 'event-resolve',
                actual: 'exp-return',
                message: '营地事件正文输出了 exp-return 标签而非 event-resolve',
            });
        }
    } else if (kind === 'expedition') {
        conclusionTag = lastExpReturnTag;
        if (!conclusionTag && lastEventResolveTag) {
            diagnostics.push({
                code: 'unexpected-conclusion-tag-kind',
                expected: 'exp-return',
                actual: 'event-resolve',
                message: '探险正文输出了 event-resolve 标签而非 exp-return',
            });
        }
    } else {
        conclusionTag = lastEventResolveTag || lastExpReturnTag;
    }

    if (conclusionTag) {
        const parts = conclusionTag.parts || [];
        const rawTargetId = String(parts[0] || '').trim();
        const summary = normalizeText(parts[1] || '', 260);
        const extraParts = parts.slice(2);
        if (id && rawTargetId && rawTargetId !== id && (!title || rawTargetId !== title)) {
            diagnostics.push({
                code: 'resolution-target-mismatch',
                expectedId: id,
                actualRef: rawTargetId,
                message: `结案标签引用「${rawTargetId}」与当前实体「${id}」不一致`,
            });
        }
        if (lastChoicesTag) {
            diagnostics.push({
                code: 'resolution-with-choices',
                message: '结案段同时输出了 [surv:event-choices] 标签，已优先按结案处理',
            });
        }
        return {
            concluded: true,
            pendingResolution: {
                kind: conclusionTag.kind,
                targetId: rawTargetId || String(id || ''),
                summary,
                extraParts,
                rawTag: conclusionTag.raw,
                settlementTags,
            },
            title: '',
            badgeLabel: '',
            choices: [],
            settlementTags,
            diagnostics,
            hasChoicesTag: Boolean(lastChoicesTag),
        };
    }

    const parsedChoices = lastChoicesTag
        ? (lastChoicesTag.parsed ? structuredClone(lastChoicesTag.parsed) : parseEventChoicesTag(lastChoicesTag))
        : null;
    const choices = withLegacyCombat(parsedChoices?.choices || [], bodyText);

    if (!choices.length) {
        diagnostics.push({
            code: 'missing-choices-tag',
            message: '未结案段落未输出有效的 [surv:event-choices|...] 标签',
        });
    }

    return {
        concluded: false,
        pendingResolution: null,
        title: parsedChoices?.title || '',
        badgeLabel: parsedChoices?.badgeLabel || '',
        choices,
        settlementTags,
        diagnostics,
        hasChoicesTag: Boolean(lastChoicesTag),
    };
}

export function eventReturnLabel(record) {
    if (record.meta?.spire) return '返回探险';
    return record.kind === 'camp-event' ? '返回营地' : '';
}

export function canForceResolve(rec) {
    return rec.phase === SEGMENT_PHASES.FORCE_RESOLVE_PENDING || rec.phase === SEGMENT_PHASES.FAILED
        || (rec.phase === SEGMENT_PHASES.VIEWING && rec.forceResolveRequired && !!rec.segments.at(-1)?.fastForwardSummary);
}

export function createImmersiveSegmentRunner({
    submitSegment = null,
    commitSegment = null,
    requestOutcomeCopy = null,
    getEventCheckContext = null,
    saveEventCheck = null,
    storage = null,
    getScope = null,
    getScopeKey = null,
    sessionId = 'default',
    branchId = 'default',
    now = () => Date.now(),
    buildTurnRequest = null,
    storagePrefix = SEGMENT_RUNNER_STORAGE_PREFIX,
} = {}) {
    const nowMs = () => {
        try {
            const v = typeof now === 'function' ? Number(now()) : Date.now();
            return Number.isFinite(v) ? v : Date.now();
        } catch {
            return Date.now();
        }
    };

    let manualScope = normalizeScopeInput({ sessionId, branchId });
    let loadedScopeKey = null;
    let records = {};
    // 楼层可从目录、内嵌阅读器直接打开；在读档/提交时登记归属，翻页不扫描历史记录。
    const segmentOrdinals = new Map();
    let loadError = null;
    let migrationDiagnostic = null;
    let corruptBlocked = false;
    let lastStorageWriteError = null;
    let runSeq = 0;

    const openingChecks = new WeakSet();
    const inFlight = new Map(); // `${scopeKey}::${id}` -> { controller, runId, scopeKey }
    const invalidationEpoch = new Map(); // `${scopeKey}::${id}` -> 递增作废纪元，用于丢弃放弃/清理后的晚到结果
    const listeners = new Set();

    function getFlightEpoch(flightKey) {
        return invalidationEpoch.get(flightKey) || 0;
    }

    function bumpFlightEpoch(flightKey) {
        const next = getFlightEpoch(flightKey) + 1;
        invalidationEpoch.set(flightKey, next);
        return next;
    }

    function discardedResult(extra = {}) {
        return {
            ok: false,
            abandoned: true,
            discarded: true,
            phase: SEGMENT_PHASES.IDLE,
            reason: 'record-cleared',
            record: null,
            ...extra,
        };
    }

    function resolveScope() {
        try {
            if (typeof getScope === 'function') {
                return normalizeScopeInput(getScope(), manualScope.sessionId, manualScope.branchId);
            }
            if (typeof getScopeKey === 'function') {
                return normalizeScopeInput(getScopeKey(), manualScope.sessionId, manualScope.branchId);
            }
        } catch {
            // 回退到 manualScope
        }
        return { ...manualScope };
    }

    function storageKeyFor(scopeKey) {
        return `${storagePrefix}${scopeKey}`;
    }

    function computeLockInfo(recordMap) {
        for (const rec of Object.values(recordMap || {})) {
            if (!rec || rec.engaged !== true) continue;
            if (rec.phase === SEGMENT_PHASES.IDLE || rec.phase === SEGMENT_PHASES.RESOLVED) continue;
            return {
                id: rec.id,
                kind: rec.kind,
                phase: rec.phase,
                segmentIndex: rec.segmentIndex,
                title: rec.title || '',
                badgeLabel: rec.badgeLabel || '',
                pendingActionSummary: rec.pendingAction?.kind === 'custom' ? rec.title
                    : rec.pendingAction?.label || rec.pendingAction?.summary || '',
                forceResolveRequired: Boolean(rec.forceResolveRequired),
            };
        }
        return null;
    }

    function notify(event, record = null, scopeKey = loadedScopeKey) {
        const lockInfo = computeLockInfo(records);
        const payload = {
            event,
            scopeKey,
            record: record ? structuredClone(record) : null,
            protagonistLocked: Boolean(lockInfo),
            lockInfo,
            loadError: loadError ? structuredClone(loadError) : null,
        };
        for (const fn of [...listeners]) {
            try { fn(payload); } catch { /* ignore subscriber error */ }
        }
    }

    function persistMapToScope(scopeKey, recordMap, allowWrite) {
        if (!allowWrite || !storage || typeof storage.setItem !== 'function' || !scopeKey) return { ok: true };
        const key = storageKeyFor(scopeKey);
        try {
            const envelope = {
                v: 1,
                scopeKey,
                updatedAt: nowMs(),
                records: recordMap,
            };
            storage.setItem(key, JSON.stringify(envelope));
            lastStorageWriteError = null;
            return { ok: true };
        } catch (err) {
            lastStorageWriteError = {
                ok: false,
                code: 'storage-write-error',
                scopeKey,
                storageKey: key,
                message: `段落运行器持久化写入失败（${key}）：${err?.message || String(err)}`,
                at: nowMs(),
            };
            return { ok: false, error: structuredClone(lastStorageWriteError) };
        }
    }

    function persistCurrent(scopeKey) {
        return persistMapToScope(scopeKey, records, !corruptBlocked);
    }

    function recoverLoadedRecords(rawRecords) {
        const nextRecords = {};
        const recoveredIds = [];
        let changed = false;

        for (const [key, rawRec] of Object.entries(rawRecords)) {
            if (!isPlainObject(rawRec) || !rawRec.id) continue;
            const rec = structuredClone(rawRec);
            if (!Array.isArray(rec.segments)) rec.segments = [];
            if (!Array.isArray(rec.choices)) rec.choices = [];
            if (!Array.isArray(rec.diagnostics)) rec.diagnostics = [];

            const currentSeg = rec.segments.find((s) => s && s.segmentIndex === rec.segmentIndex) || null;
            const hasCurrentBody = Boolean(currentSeg && typeof currentSeg.body === 'string' && currentSeg.body.trim().length > 0);
            if (hasCurrentBody && !currentSeg.eventCheck && !rec.isConclusionSegment
                && !rec.forceResolveRequired && rec.phase !== SEGMENT_PHASES.RESOLVED) {
                // 旧段落原文原样保留，仅恢复当前决策，避免每次阅读器渲染重扫正文。
                rec.choices = withLegacyCombat(rec.choices, currentSeg.body);
            }

            if (rec.phase === SEGMENT_PHASES.GENERATING || rec.phase === SEGMENT_PHASES.PROCESSING) {
                if (!hasCurrentBody) {
                    const prevPhase = rec.phase;
                    rec.phase = SEGMENT_PHASES.FAILED;
                    rec.lastError = {
                        code: 'background-generation-interrupted',
                        message: '后台生成已中断',
                        previousPhase: prevPhase,
                        stage: rec.retrySnapshot?.stage || (rec.segmentIndex <= 1 ? 'opening' : 'advance'),
                        segmentIndex: rec.segmentIndex,
                        at: nowMs(),
                    };
                    rec.updatedAt = nowMs();
                    recoveredIds.push(rec.id);
                    changed = true;
                }
            } else if (rec.phase === SEGMENT_PHASES.SEGMENT_READY) {
                const latestSeg = rec.segments[rec.segments.length - 1] || null;
                const hasReadyBody = Boolean(latestSeg && typeof latestSeg.body === 'string' && latestSeg.body.trim().length > 0);
                if (!hasReadyBody) {
                    rec.phase = SEGMENT_PHASES.FAILED;
                    rec.lastError = {
                        code: 'missing-segment-body',
                        message: '待观看段落缺少正文内容，需重新生成',
                        previousPhase: SEGMENT_PHASES.SEGMENT_READY,
                        stage: rec.retrySnapshot?.stage || (rec.segmentIndex <= 1 ? 'opening' : 'advance'),
                        segmentIndex: rec.segmentIndex,
                        at: nowMs(),
                    };
                    rec.updatedAt = nowMs();
                    recoveredIds.push(rec.id);
                    changed = true;
                }
            }

            for (const seg of rec.segments) {
                if (seg?.committed && seg.ordinal) segmentOrdinals.set(seg.ordinal, seg.turnId);
            }
            nextRecords[key] = rec;
        }

        return { nextRecords, recoveredIds, changed };
    }

    // 只迁移持久化数据，不启动或导入旧运行器。完整原档留在 envelope 中供诊断/恢复。
    function mapLegacyCampRecords(envelope, scope) {
        const mapped = {};
        const candidates = Object.entries(isPlainObject(envelope?.readyByEventId) ? envelope.readyByEventId : {});
        if (envelope?.event != null) candidates.push(['', envelope.event]); // current 覆盖同一事件的预生成副本
        if (!isPlainObject(envelope) || envelope.v !== 2 || !isPlainObject(envelope.readyByEventId)) {
            candidates.push(['legacy-recovery', { phase: 'invalid-envelope' }]);
        }
        for (const [key, value] of candidates) {
            const old = isPlainObject(value) ? value : {};
            const id = String(old.linkedEventId || key || old.eventId || 'legacy-recovery');
            const outcomeStage = old.phase === 'processing' || old.phase === 'outcome-ready' || old.retryStage === 'outcome';
            const index = outcomeStage ? 2 : 1;
            const ts = Number(old.updatedAt) || nowMs();
            const body = typeof old.openingBody === 'string' ? old.openingBody : '';
            const committed = Number.isInteger(old.openingOrdinal) && old.openingOrdinal >= 1;
            const parsed = parseSegmentOutcome(body, { kind: 'camp-event', id, title: old.title });
            const choices = (Array.isArray(old.choices) && old.choices.length ? old.choices : parsed.choices)
                .filter(isPlainObject).map(choice => ({ ...choice, type: choice.type || 'settle' }));
            const segments = [];
            const makeSegment = (segmentIndex, text, ordinal, turnId, input) => ({
                segmentIndex, markerId: makeDefaultMarkerId('camp-event', id, segmentIndex, 'legacy'),
                input: String(input || ''), playerText: String(input || ''), turnPrompts: [], body: text,
                sessionId: old.expectedSessionId || scope.sessionId, branchId: old.expectedBranchId || scope.branchId,
                committed: Number.isInteger(ordinal) && ordinal >= 1, ordinal: ordinal ?? null, turnId: turnId || null,
                createdAt: ts, committedAt: Number.isInteger(ordinal) ? ts : null,
            });
            if (body.trim() || committed) segments.push(makeSegment(1, body, old.openingOrdinal, old.openingTurnId, old.openingInput));
            let phase = SEGMENT_PHASES.FAILED;
            let diagnostic = 'legacy-state-requires-recovery';
            let pendingResolution = null;
            if (old.phase === 'opening-ready' && body.trim() && old.staged && !committed) {
                phase = SEGMENT_PHASES.SEGMENT_READY;
                diagnostic = 'legacy-opening-migrated';
                pendingResolution = parsed.pendingResolution;
            } else if (old.phase === 'opening-ready' && committed) {
                phase = SEGMENT_PHASES.VIEWING;
                diagnostic = 'legacy-committed-opening-migrated';
            } else if (old.phase === 'outcome-ready' && Number.isInteger(old.outcomeOrdinal) && old.outcomeOrdinal >= 1) {
                phase = SEGMENT_PHASES.VIEWING;
                diagnostic = 'legacy-outcome-migrated';
                segments.push(makeSegment(2, '', old.outcomeOrdinal, old.outcomeTurnId, old.chosenAction?.text));
                pendingResolution = { kind: 'event-resolve', targetId: id, summary: String(old.outcomeNarrative || ''),
                    settlementTags: [], legacySettlementLines: structuredClone(old.settlementLines || []) };
            } else if (old.phase === 'idle' || old.phase === 'completed') {
                phase = old.phase === 'completed' ? SEGMENT_PHASES.RESOLVED : SEGMENT_PHASES.IDLE;
                diagnostic = 'legacy-terminal-migrated';
            }
            const action = isPlainObject(old.chosenAction) ? structuredClone(old.chosenAction) : null;
            const playerText = String((outcomeStage ? action?.text || action?.label : old.openingInput) || `继续处理营地事件「${old.title || id}」`);
            mapped[id] = {
                kind: 'camp-event', id, title: String(old.title || '旧版营地事件恢复'), badgeLabel: String(old.badgeLabel || '旧档恢复'),
                phase, engaged: outcomeStage || committed || (!old.stageOnly && !['pregenerating', 'opening-ready'].includes(old.phase) && old.retryStage !== 'pregenerate'),
                segmentIndex: index, segments, choices,
                pendingAction: action, isConclusionSegment: Boolean(pendingResolution), pendingResolution,
                resolution: old.phase === 'completed' ? { mode: 'legacy-completed' } : null,
                forceResolveRequired: false, forceResolved: false, forceResolveDiagnostic: null,
                diagnostics: [{ code: diagnostic, previousPhase: old.phase || null, at: nowMs() }],
                lastError: phase === SEGMENT_PHASES.FAILED ? { code: diagnostic,
                    message: `旧版事件需手动恢复：${String(old.lastError || old.phase || '记录损坏')}；可重试、强制结案或放弃`, stage: outcomeStage ? 'custom' : 'opening', at: nowMs() } : null,
                retrySnapshot: phase === SEGMENT_PHASES.FAILED ? {
                    stage: outcomeStage ? 'custom' : 'opening', segmentIndex: index,
                    playerText, input: playerText, markerId: makeDefaultMarkerId('camp-event', id, index, 'legacy'),
                    turnPrompts: [{ position: 'system', content: `旧版营地事件恢复。事件：${old.title || id}。已知开篇：${body}。玩家行动：${action?.text || action?.label || ''}。请承接现场生成${outcomeStage ? '处置结局' : '开篇'}，保留 IGS 舞台与生存标签。` }],
                    action, retryCount: Number(old.retryCount) || 0,
                } : null,
                meta: { linkedEventId: old.linkedEventId || key || old.eventId || id, legacyRecord: structuredClone(value),
                    day: old.day, anchorType: old.anchorType, anchorId: old.anchorId, npcName: old.npcName,
                    xPct: old.xPct, yPct: old.yPct,
                    legacySettlementLines: structuredClone(old.settlementLines || []) },
                createdAt: ts, updatedAt: ts,
            };
        }
        return mapped;
    }

    function migrateLegacyCampStorage(scope, key, newRaw) {
        const oldKey = `${LEGACY_CAMP_RUNNER_STORAGE_PREFIX}${scope.scopeKey}`;
        let oldRaw;
        try { oldRaw = storage.getItem(oldKey); }
        catch (error) {
            if (newRaw != null && newRaw !== '') {
                migrationDiagnostic = { code: 'legacy-storage-read-failed', legacyStorageKey: oldKey,
                    reason: 'new-storage-authoritative', message: error?.message || String(error) };
                return newRaw;
            }
            throw error;
        }
        if (oldRaw == null || oldRaw === '') return newRaw;
        if (newRaw != null && newRaw !== '') {
            migrationDiagnostic = { code: 'legacy-and-new-storage-coexist', storageKey: key, legacyStorageKey: oldKey, reason: 'new-storage-authoritative' };
            return newRaw;
        }
        let legacy;
        try { legacy = JSON.parse(oldRaw); } catch { legacy = null; }
        const next = { v: 1, scopeKey: scope.scopeKey, updatedAt: nowMs(),
            records: mapLegacyCampRecords(legacy, scope),
            migration: { sourceKey: oldKey, sourceRaw: oldRaw, at: nowMs() } };
        const serialized = JSON.stringify(next);
        if (typeof storage.setItem !== 'function') throw new Error('legacy-migration-storage-not-writable');
        storage.setItem(key, serialized);
        if (storage.getItem(key) !== serialized) throw new Error('legacy-migration-readback-mismatch');
        // 校验新档后才标记旧档；标记失败也不删除源数据，新档仍为权威。
        storage.setItem(oldKey, JSON.stringify({ ...(isPlainObject(legacy) ? legacy : { sourceRaw: oldRaw }),
            segmentRunnerMigration: { storageKey: key, verifiedAt: nowMs() } }));
        migrationDiagnostic = { code: 'legacy-storage-migrated', storageKey: key, legacyStorageKey: oldKey,
            recoveredIds: Object.keys(next.records) };
        return serialized;
    }

    function load() {
        const scope = resolveScope();
        const key = storageKeyFor(scope.scopeKey);
        loadedScopeKey = scope.scopeKey;
        records = {};
        segmentOrdinals.clear();
        loadError = null;
        corruptBlocked = false;
        migrationDiagnostic = null;

        if (!storage || typeof storage.getItem !== 'function') {
            return { ok: true, scopeKey: scope.scopeKey, storageKey: key, records: {}, recoveredIds: [] };
        }

        let raw = null;
        try {
            raw = storage.getItem(key);
            try { raw = migrateLegacyCampStorage(scope, key, raw); }
            catch (error) {
                const wrapped = new Error(`legacy-migration-failed: ${error?.message || String(error)}`);
                wrapped.code = 'legacy-migration-failed';
                throw wrapped;
            }
        } catch (err) {
            loadError = {
                ok: false,
                code: err?.code || 'storage-read-error',
                scopeKey: scope.scopeKey,
                storageKey: key,
                message: `段落运行器读取存储失败（${key}）：${err?.message || String(err)}`,
                cause: err?.message || String(err),
                detectedAt: nowMs(),
            };
            corruptBlocked = true;
            return { ok: false, scopeKey: scope.scopeKey, storageKey: key, error: structuredClone(loadError) };
        }

        if (raw == null || raw === '') {
            return { ok: true, scopeKey: scope.scopeKey, storageKey: key, records: {}, recoveredIds: [] };
        }

        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (err) {
            loadError = {
                ok: false,
                code: 'storage-corrupt',
                scopeKey: scope.scopeKey,
                storageKey: key,
                message: `段落运行器持久化 JSON 损坏（${key}）：${err?.message || String(err)}`,
                cause: err?.message || String(err),
                rawPreview: typeof raw === 'string' ? raw.slice(0, 120) : '',
                detectedAt: nowMs(),
            };
            corruptBlocked = true;
            return { ok: false, scopeKey: scope.scopeKey, storageKey: key, error: structuredClone(loadError) };
        }

        if (!isPlainObject(parsed) || parsed.v !== 1 || !isPlainObject(parsed.records)) {
            loadError = {
                ok: false,
                code: 'storage-corrupt',
                scopeKey: scope.scopeKey,
                storageKey: key,
                message: `段落运行器持久化数据结构无效（${key}）：期望 v=1 且 records 为对象`,
                cause: 'invalid-envelope-shape',
                rawPreview: typeof raw === 'string' ? raw.slice(0, 120) : '',
                detectedAt: nowMs(),
            };
            corruptBlocked = true;
            return { ok: false, scopeKey: scope.scopeKey, storageKey: key, error: structuredClone(loadError) };
        }

        const { nextRecords, recoveredIds, changed } = recoverLoadedRecords(parsed.records);
        records = nextRecords;
        if (changed) {
            persistCurrent(scope.scopeKey);
        }

        return {
            ok: true,
            scopeKey: scope.scopeKey,
            storageKey: key,
            records: structuredClone(records),
            recoveredIds,
            migrationDiagnostic: migrationDiagnostic ? structuredClone(migrationDiagnostic) : null,
        };
    }

    function ensureLoaded() {
        const scope = resolveScope();
        if (loadedScopeKey !== scope.scopeKey) {
            load();
        }
        return scope;
    }

    function guardCorruptStorage() {
        if (!corruptBlocked) return null;
        return {
            ok: false,
            reason: 'storage-corrupt',
            error: structuredClone(loadError),
        };
    }

    function setScope(scopeOrKey) {
        manualScope = normalizeScopeInput(scopeOrKey, manualScope.sessionId, manualScope.branchId);
        return load();
    }

    function clearCorruptStorage() {
        const scope = resolveScope();
        const key = storageKeyFor(scope.scopeKey);
        if (storage) {
            if (typeof storage.removeItem === 'function') {
                storage.removeItem(key);
            } else if (typeof storage.setItem === 'function') {
                storage.setItem(key, JSON.stringify({ v: 1, scopeKey: scope.scopeKey, updatedAt: nowMs(), records: {} }));
            }
        }
        loadedScopeKey = scope.scopeKey;
        records = {};
        segmentOrdinals.clear();
        loadError = null;
        corruptBlocked = false;
        notify('storage-cleared', null, scope.scopeKey);
        return { ok: true, scopeKey: scope.scopeKey, storageKey: key };
    }

    async function prepareEventCheck(scope, rec, requestSpec, isInvalidated) {
        const { checkId } = requestSpec.action;
        const source = rec.segments.at(-1);
        const check = source.eventCheck;
        const context = getEventCheckContext ? await getEventCheckContext() : {};
        const stale = () => isInvalidated() || records[rec.id] !== rec || scope.scopeKey !== resolveScope().scopeKey;
        if (stale()) throw new Error('剧情存档已变化');
        if (!context || context.ok === false || context.pendingReadError) throw new Error('营地记录读取失败');

        // 重试与重载优先采用日志或原段回执。先保存原段和重试快照，再写草稿，最后才能请求模型。
        const saved = context.preview?.eventChecks?.[checkId];
        const result = saved || source.checkResult || runEventCheck({
            eventId: rec.meta?.linkedEventId || rec.id, segmentIndex: source.segmentIndex,
            check, state: context.preview, getAbilityScore: context.getAbilityScore,
        });
        source.checkResult = result;
        const op = { v: 1, op: 'chronicle-add', chronicleId: checkId, kind: 'event',
            title: rec.title || '营地事件', summary: check.intent, eventCheck: result };
        requestSpec.turnPrompts = [{ id: 'igs-survival-event-outcome', role: 'system', position: 'system',
            content: buildEventCheckOutcomePrompt(check, result) }];
        rec.retrySnapshot = structuredClone(requestSpec);
        const written = persistCurrent(scope.scopeKey);
        if (!written.ok) throw Object.assign(new Error(written.error.message), written.error);
        if (!saved && saveEventCheck) {
            const enqueued = await saveEventCheck(context.scope, op);
            if (!enqueued?.ok) throw new Error(enqueued?.message || '剧情记录保存失败');
        }
        if (stale()) throw new Error('剧情存档已变化');
        return { op, preview: context.preview };
    }

    async function executeGeneration({ scope, originRecords, rec, requestSpec, externalSignal = null, expectedEpoch = null }) {
        const flightKey = `${scope.scopeKey}::${rec.id}`;
        const myEpoch = expectedEpoch != null ? expectedEpoch : getFlightEpoch(flightKey);
        const isInvalidated = () => getFlightEpoch(flightKey) !== myEpoch || originRecords[rec.id] !== rec;
        if (isInvalidated()) {
            return discardedResult();
        }
        if (inFlight.has(flightKey)) {
            return {
                ok: false,
                reason: 'generation-in-progress',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        const controller = new AbortController();
        const runId = ++runSeq;
        inFlight.set(flightKey, { controller, runId, scopeKey: scope.scopeKey });

        const onExternalAbort = () => {
            try { controller.abort(externalSignal?.reason || 'aborted'); } catch { /* ignore */ }
        };
        if (externalSignal) {
            if (externalSignal.aborted) onExternalAbort();
            else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        const commitScopeUpdate = (eventName) => {
            const curScope = resolveScope();
            const stillSameScope = curScope.scopeKey === scope.scopeKey && loadedScopeKey === scope.scopeKey;
            persistMapToScope(scope.scopeKey, originRecords, true);
            if (stillSameScope) {
                notify(eventName, rec, scope.scopeKey);
            }
        };

        try {
            let res;
            let checkOp;
            let preview;
            try {
                if (requestSpec.action?.checkId) {
                    ({ op: checkOp, preview } = await prepareEventCheck(scope, rec, requestSpec, isInvalidated));
                    if (isInvalidated()) return discardedResult();
                }
                res = await submitSegment({
                    ...(checkOp ? { checkOp } : {}),
                    kind: rec.kind,
                    id: rec.id,
                    segmentIndex: rec.segmentIndex,
                    playerText: requestSpec.playerText,
                    turnPrompts: cloneTurnPrompts(requestSpec.turnPrompts),
                    markerId: requestSpec.markerId,
                    signal: controller.signal,
                    action: requestSpec.action ? structuredClone(requestSpec.action) : null,
                    record: structuredClone(rec),
                });
            } catch (err) {
                if (isInvalidated()) {
                    return discardedResult();
                }
                const aborted = controller.signal.aborted || err?.name === 'AbortError';
                const code = aborted ? 'generation-aborted' : String(err?.code || 'segment-generation-failed');
                const message = aborted
                    ? '段落生成已取消'
                    : normalizeText(err?.message || String(err) || '段落生成失败', 240);
                rec.phase = SEGMENT_PHASES.FAILED;
                rec.lastError = {
                    code,
                    message,
                    stage: requestSpec.stage,
                    segmentIndex: rec.segmentIndex,
                    at: nowMs(),
                };
                rec.updatedAt = nowMs();
                commitScopeUpdate('failed');
                return {
                    ok: false,
                    phase: rec.phase,
                    reason: code,
                    error: structuredClone(rec.lastError),
                    record: structuredClone(rec),
                };
            }

            if (isInvalidated()) {
                return discardedResult();
            }

            if (controller.signal.aborted) {
                rec.phase = SEGMENT_PHASES.FAILED;
                rec.lastError = {
                    code: 'generation-aborted',
                    message: '段落生成已取消',
                    stage: requestSpec.stage,
                    segmentIndex: rec.segmentIndex,
                    at: nowMs(),
                };
                rec.updatedAt = nowMs();
                commitScopeUpdate('failed');
                return {
                    ok: false,
                    phase: rec.phase,
                    reason: 'generation-aborted',
                    error: structuredClone(rec.lastError),
                    record: structuredClone(rec),
                };
            }

            const { body: rawBody, meets } = takeEventRecruits(typeof res?.body === 'string' ? res.body : '', checkOp, preview);
            const eventId = rec.meta?.linkedEventId || rec.id;
            const concluding = requestSpec.action?.kind === 'conclude';
            // 有人待邀时延后收尾，即使模型误附结案也不能在玩家选择前自动结案。
            let story = checkOp ? eventStoryBody(rawBody, eventId, meets.length > 0) : rawBody;
            // 错误目标不能进入正文重放（探险返营可能回退命中当前小队），也不接入下一轮选择或检定。
            const expectedTag = rec.kind === 'expedition' ? 'exp-return' : 'event-resolve';
            if (concluding) {
                for (const tag of parseBodySurvivalTags(story)) {
                    if (tag.kind === 'event-choices' || tag.kind === 'event-check'
                        || (['event-resolve', 'exp-return'].includes(tag.kind) && (tag.kind !== expectedTag || tag.parts[0] !== eventId))) {
                        story = story.replace(tag.raw, '');
                    }
                }
            }
            const outcome = parseSegmentOutcome(story, {
                kind: rec.kind, id: eventId, title: rec.title,
                allowCheck: !concluding && !checkOp && !requestSpec.action?.reportId,
            });
            const body = outcome.check ? eventStoryBody(story) : story;
            const fastForward = concluding && Boolean(eventReturnLabel(rec));
            const summary = fastForward ? fastForwardSummary(body) : '';
            const hasBody = fastForward ? summary : body.trim();
            if (!res || res.ok === false || !hasBody) {
                const code = String(res?.code || res?.reason || (hasBody ? 'segment-generation-failed' : 'segment-body-empty'));
                const message = normalizeText(res?.message || (hasBody ? '段落生成失败' : '模型返回正文为空'), 240);
                rec.phase = SEGMENT_PHASES.FAILED;
                rec.lastError = {
                    code,
                    message,
                    stage: requestSpec.stage,
                    segmentIndex: rec.segmentIndex,
                    at: nowMs(),
                };
                rec.updatedAt = nowMs();
                commitScopeUpdate('failed');
                return {
                    ok: false,
                    phase: rec.phase,
                    reason: code,
                    error: structuredClone(rec.lastError),
                    record: structuredClone(rec),
                };
            }

            const segment = {
                segmentIndex: rec.segmentIndex,
                ...(concluding ? { action: requestSpec.action } : {}),
                ...(summary ? { fastForwardSummary: summary } : {}),
                ...(requestSpec.action?.reportId ? { reportId: requestSpec.action.reportId } : {}),
                ...(outcome.check ? { eventCheck: outcome.check } : {}),
                ...(checkOp ? { checkId: checkOp.chronicleId } : {}),
                ...(meets.length ? { meets } : {}),
                markerId: requestSpec.markerId,
                input: String(res.input ?? requestSpec.input ?? requestSpec.playerText ?? ''),
                playerText: String(requestSpec.playerText ?? ''),
                turnPrompts: cloneTurnPrompts(requestSpec.turnPrompts),
                body,
                sessionId: String(res.sessionId || scope.sessionId || 'default'),
                branchId: String(res.branchId || scope.branchId || 'default'),
                committed: false,
                turnId: null,
                ordinal: null,
                createdAt: nowMs(),
                committedAt: null,
            };

            const existingIdx = rec.segments.findIndex((s) => s && s.segmentIndex === segment.segmentIndex);
            if (existingIdx >= 0) rec.segments[existingIdx] = segment;
            else rec.segments.push(segment);

            if (!rec.title && outcome.title) rec.title = outcome.title;
            if (!rec.badgeLabel && outcome.badgeLabel) rec.badgeLabel = outcome.badgeLabel;
            for (const d of outcome.diagnostics) {
                rec.diagnostics.push({ ...d, segmentIndex: rec.segmentIndex, at: nowMs() });
            }

            rec.lastError = null;
            rec.retrySnapshot = null;
            rec.pendingAction = null;

            if (outcome.concluded) {
                rec.phase = SEGMENT_PHASES.SEGMENT_READY;
                rec.isConclusionSegment = true;
                rec.pendingResolution = outcome.pendingResolution;
                rec.choices = [];
                rec.forceResolveRequired = false;
                rec.forceResolveDiagnostic = null;
            } else if (concluding) {
                const diag = {
                    code: 'conclusion-without-resolution',
                    kind: rec.kind,
                    id: rec.id,
                    segmentIndex: rec.segmentIndex,
                    expectedTag,
                    message: fastForward ? '快进缺少当前目标的结案标签，按正文摘要结案。' : `收束正文缺少当前目标的 [surv:${expectedTag}|${eventId}|...] 结案标签，请强制结案或放弃。`,
                    detectedAt: nowMs(),
                };
                rec.phase = fastForward ? SEGMENT_PHASES.SEGMENT_READY : SEGMENT_PHASES.FORCE_RESOLVE_PENDING;
                rec.isConclusionSegment = fastForward;
                rec.pendingResolution = null;
                rec.choices = [];
                rec.forceResolveRequired = true;
                rec.forceResolveDiagnostic = diag;
                rec.diagnostics.push(diag);
            } else {
                rec.phase = SEGMENT_PHASES.SEGMENT_READY;
                rec.isConclusionSegment = false;
                rec.pendingResolution = null;
                rec.choices = outcome.choices;
                if (meets.length) {
                    if (!rec.choices.some(c => c.type === 'settle')) {
                        rec.choices.push({ id: 'leave', type: 'settle', label: '告辞' });
                    }
                    for (const { survivorId, name, description } of meets) {
                        rec.choices.push({ id: survivorId, survivorId, type: 'recruit', label: `招募 ${name}`, desc: description });
                    }
                }
                rec.forceResolveRequired = false;
                rec.forceResolveDiagnostic = null;
            }

            rec.updatedAt = nowMs();
            commitScopeUpdate(rec.phase);

            return {
                ok: true,
                phase: rec.phase,
                segment: structuredClone(segment),
                choices: structuredClone(rec.choices),
                isConclusionSegment: rec.isConclusionSegment,
                pendingResolution: structuredClone(rec.pendingResolution),
                forceResolveRequired: rec.forceResolveRequired,
                forceResolveDiagnostic: structuredClone(rec.forceResolveDiagnostic),
                record: structuredClone(rec),
            };
        } finally {
            const curFlight = inFlight.get(flightKey);
            if (curFlight && curFlight.runId === runId) {
                inFlight.delete(flightKey);
            }
            if (externalSignal) {
                externalSignal.removeEventListener('abort', onExternalAbort);
            }
        }
    }

    async function start(kind, id, opening = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        if (!SEGMENT_RUNNER_KINDS.includes(kind)) {
            return { ok: false, reason: 'invalid-kind', message: `不支持的运行类型：${String(kind)}` };
        }
        const entityId = String(id || '').trim();
        if (!entityId) {
            return { ok: false, reason: 'invalid-id', message: '实体 id 不能为空' };
        }
        if (typeof submitSegment !== 'function') {
            return { ok: false, reason: 'submit-segment-unavailable', message: '未注入 submitSegment 回调' };
        }

        const existing = records[entityId];
        if (existing && existing.phase !== SEGMENT_PHASES.RESOLVED && existing.phase !== SEGMENT_PHASES.IDLE) {
            return {
                ok: false,
                reason: 'record-already-active',
                phase: existing.phase,
                record: structuredClone(existing),
            };
        }

        const opts = isPlainObject(opening) ? opening : {};
        const segmentIndex = 1;
        const engaged = kind === 'expedition' ? true : opts.pregenerate !== true;

        const originRecords = records;
        const flightKey = `${scope.scopeKey}::${entityId}`;
        const myEpoch = getFlightEpoch(flightKey);
        const ts = nowMs();
        const rec = {
            kind,
            id: entityId,
            title: normalizeText(opts.title || '', 64),
            badgeLabel: normalizeText(opts.badgeLabel || '', 16),
            phase: SEGMENT_PHASES.GENERATING,
            engaged,
            segmentIndex,
            segments: [],
            choices: [],
            pendingAction: null,
            isConclusionSegment: false,
            pendingResolution: null,
            resolution: null,
            forceResolveRequired: false,
            forceResolved: false,
            forceResolveDiagnostic: null,
            diagnostics: [],
            lastError: null,
            retrySnapshot: null,
            meta: isPlainObject(opts.meta) ? structuredClone(opts.meta) : {},
            createdAt: ts,
            updatedAt: ts,
        };

        let playerText = opts.playerText != null ? String(opts.playerText) : '';
        let input = opts.input != null ? String(opts.input) : playerText;
        let turnPrompts = cloneTurnPrompts(opts.turnPrompts);
        let markerId = String(opts.markerId || makeDefaultMarkerId(kind, entityId, segmentIndex));

        if (typeof buildTurnRequest === 'function' && (opts.playerText == null || opts.turnPrompts == null)) {
            try {
                const built = await buildTurnRequest({
                    kind,
                    id: entityId,
                    stage: 'opening',
                    segmentIndex,
                    action: null,
                    record: structuredClone(rec),
                });
                if (getFlightEpoch(flightKey) !== myEpoch) {
                    return discardedResult();
                }
                if (built && typeof built === 'object') {
                    if (opts.playerText == null && built.playerText != null) playerText = String(built.playerText);
                    if (opts.input == null) {
                        input = built.input != null ? String(built.input) : playerText;
                    }
                    if (opts.turnPrompts == null && Array.isArray(built.turnPrompts)) {
                        turnPrompts = cloneTurnPrompts(built.turnPrompts);
                    }
                    if (!opts.markerId && built.markerId) markerId = String(built.markerId);
                }
            } catch (err) {
                if (getFlightEpoch(flightKey) !== myEpoch) {
                    return discardedResult();
                }
                rec.phase = SEGMENT_PHASES.FAILED;
                rec.lastError = {
                    code: 'build-turn-request-failed',
                    message: normalizeText(err?.message || String(err) || '构造首段请求失败', 240),
                    stage: 'opening',
                    segmentIndex,
                    at: nowMs(),
                };
                rec.retrySnapshot = {
                    stage: 'opening',
                    segmentIndex,
                    playerText,
                    input,
                    turnPrompts,
                    markerId,
                    action: null,
                    retryCount: 0,
                };
                originRecords[entityId] = rec;
                persistCurrent(scope.scopeKey);
                notify('failed', rec, scope.scopeKey);
                return {
                    ok: false,
                    phase: rec.phase,
                    reason: rec.lastError.code,
                    error: structuredClone(rec.lastError),
                    record: structuredClone(rec),
                };
            }
        }

        if (getFlightEpoch(flightKey) !== myEpoch) {
            return discardedResult();
        }
        const requestSpec = {
            stage: 'opening',
            segmentIndex,
            playerText,
            input: input || playerText,
            turnPrompts,
            markerId,
            action: null,
            retryCount: 0,
        };
        rec.retrySnapshot = structuredClone(requestSpec);
        originRecords[entityId] = rec;
        const persisted = persistCurrent(scope.scopeKey);
        if (!persisted.ok) return snapshotWriteFailed(scope, rec, persisted, 'opening', segmentIndex);
        notify('generating', rec, scope.scopeKey);

        return executeGeneration({
            scope,
            originRecords,
            rec,
            requestSpec,
            externalSignal: opts.signal || null,
            expectedEpoch: myEpoch,
        });
    }

    // 结算文案随待结案记录持久化，Promise 只在当前运行器内复用，不参与落账。
    const outcomeFlights = new WeakMap();
    function prepareOutcomeCopy(id) {
        const { scopeKey } = ensureLoaded();
        const rec = records[id];
        const pending = rec?.pendingResolution;
        const seg = rec?.segments.at(-1);
        if (!pending?.rawTag || !rec.isConclusionSegment || !seg?.committed || seg.action?.kind === 'conclude'
            || !eventReturnLabel(rec) || !requestOutcomeCopy) return null;
        if (pending.copy) return Promise.resolve(pending.copy);
        if (outcomeFlights.has(pending)) return outcomeFlights.get(pending);
        if (rec.diagnostics.some(d => d.segmentIndex === seg.segmentIndex && d.code === 'resolution-target-mismatch')) return null;
        const current = () => scopeKey === resolveScope().scopeKey && records[id]?.pendingResolution === pending;
        const flight = generateOutcomeCopy(rec, prompt => requestOutcomeCopy(prompt, current))
            .catch(() => {
                if (current()) rec.diagnostics.push({ code: 'outcome-copy-failed', segmentIndex: seg.segmentIndex, at: nowMs() });
                return { narrative: pending.summary, impacts: [] };
            }).then(copy => {
                if (current()) {
                    pending.copy = copy;
                    persistCurrent(scopeKey);
                }
                return copy;
            });
        outcomeFlights.set(pending, flight);
        return flight;
    }

    async function openSegment(id, opts = {}) {
        const scope = ensureLoaded();
        const rec = records[String(id || '').trim()];
        const source = rec?.segments?.at(-1);
        if (!source?.eventCheck && !source?.checkId) return commitReadySegment(id, opts);
        if (openingChecks.has(source) || rec.segmentIndex !== source.segmentIndex) return { ok: true, duplicate: true };
        openingChecks.add(source);
        try {
            const opened = source.committed && rec.phase === SEGMENT_PHASES.VIEWING
                ? { ok: true, ordinal: source.ordinal, record: structuredClone(rec) }
                : await commitReadySegment(id, opts);
            if (!opened.ok || source.checkId) return opened;
            if (scope.scopeKey !== resolveScope().scopeKey || records[rec.id] !== rec) return discardedResult();
            const checkId = eventCheckId(rec.meta?.linkedEventId || rec.id, source.segmentIndex);
            const outcomeFlight = advanceWithAction(scope, rec, {
                stage: 'event-outcome', action: { kind: 'event-outcome', checkId, text: '我静待事态发展。', label: rec.title },
            });
            return { ...opened, outcomeFlight };
        } finally {
            openingChecks.delete(source);
        }
    }

    async function commitReadySegment(id, opts) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }
        if (rec.phase !== SEGMENT_PHASES.SEGMENT_READY && rec.phase !== SEGMENT_PHASES.FORCE_RESOLVE_PENDING) {
            return {
                ok: false,
                reason: 'segment-not-openable',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        const seg = rec.segments[rec.segments.length - 1];
        if (!seg || typeof seg.body !== 'string' || !seg.body.trim()) {
            return {
                ok: false,
                reason: 'missing-segment-body',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        if (seg.committed) {
            rec.engaged = true;
            if (rec.phase === SEGMENT_PHASES.SEGMENT_READY) {
                rec.phase = SEGMENT_PHASES.VIEWING;
            }
            rec.updatedAt = nowMs();
            persistCurrent(scope.scopeKey);
            notify(rec.phase, rec, scope.scopeKey);
            return {
                ok: true,
                alreadyCommitted: true,
                phase: rec.phase,
                segment: structuredClone(seg),
                turnId: seg.turnId,
                ordinal: seg.ordinal,
                choices: structuredClone(rec.choices),
                isConclusionSegment: rec.isConclusionSegment,
                pendingResolution: structuredClone(rec.pendingResolution),
                forceResolveRequired: rec.forceResolveRequired,
                forceResolveDiagnostic: structuredClone(rec.forceResolveDiagnostic),
                record: structuredClone(rec),
            };
        }

        if (typeof commitSegment !== 'function') {
            return { ok: false, reason: 'commit-segment-unavailable', message: '未注入 commitSegment 回调' };
        }

        const originRecords = records;
        const flightKey = `${scope.scopeKey}::${rec.id}`;
        const myEpoch = getFlightEpoch(flightKey);
        const isInvalidated = () => getFlightEpoch(flightKey) !== myEpoch || originRecords[rec.id] !== rec;
        let commitRes;
        try {
            // 段落及提议已一起持久化。中途断开后重开同一段，按日志与草稿预览只补缺失的人。
            if (seg.meets?.length) {
                const view = await getEventCheckContext();
                const stale = () => isInvalidated() || scope.scopeKey !== resolveScope().scopeKey;
                if (stale()) return discardedResult();
                if (!view?.preview || view.ok === false || view.pendingReadError
                    || view.preview.eventChecks?.[seg.checkId]?.passed !== true) throw new Error('营地记录读取失败');
                for (const meet of seg.meets) {
                    if (view.preview.survivors?.byId?.[meet.survivorId]) continue;
                    const saved = await saveEventCheck(view.scope, meet);
                    if (stale()) return discardedResult();
                    if (!saved?.ok) throw new Error('访客记录保存失败');
                }
            }
            // 预生成后可能跨日、建床或失去床位；只按玩家接入此段时的预览改写待提交副本。
            const body = await prepareCompanionsForCommit(seg.body, getEventCheckContext);
            if (isInvalidated() || scope.scopeKey !== resolveScope().scopeKey) return discardedResult();
            commitRes = await commitSegment({
                kind: rec.kind,
                id: rec.id,
                segmentIndex: seg.segmentIndex,
                action: seg.action,
                reportId: seg.reportId,
                checkId: seg.checkId,
                input: opts.input != null ? String(opts.input) : seg.input,
                body,
                markerId: opts.markerId || seg.markerId,
                expectedSessionId: opts.expectedSessionId ?? seg.sessionId,
                expectedBranchId: opts.expectedBranchId ?? seg.branchId,
            });
        } catch (err) {
            if (isInvalidated()) {
                return discardedResult();
            }
            rec.lastError = {
                code: String(err?.code || 'commit-segment-failed'),
                message: normalizeText(err?.message || String(err) || '接入段落失败', 240),
                stage: 'commit',
                segmentIndex: seg.segmentIndex,
                at: nowMs(),
            };
            rec.updatedAt = nowMs();
            persistMapToScope(scope.scopeKey, originRecords, true);
            if (resolveScope().scopeKey === scope.scopeKey) notify('commit-failed', rec, scope.scopeKey);
            return {
                ok: false,
                reason: 'commit-failed',
                phase: rec.phase,
                error: structuredClone(rec.lastError),
                record: structuredClone(rec),
            };
        }

        if (isInvalidated()) {
            return discardedResult();
        }
        if (!commitRes || commitRes.ok === false) {
            rec.lastError = {
                code: String(commitRes?.code || commitRes?.reason || 'commit-segment-failed'),
                message: normalizeText(commitRes?.message || '接入段落失败', 240),
                stage: 'commit',
                segmentIndex: seg.segmentIndex,
                at: nowMs(),
            };
            rec.updatedAt = nowMs();
            persistMapToScope(scope.scopeKey, originRecords, true);
            if (resolveScope().scopeKey === scope.scopeKey) notify('commit-failed', rec, scope.scopeKey);
            return {
                ok: false,
                reason: 'commit-failed',
                phase: rec.phase,
                error: structuredClone(rec.lastError),
                record: structuredClone(rec),
            };
        }

        seg.committed = true;
        seg.turnId = commitRes.turnId ?? seg.turnId ?? null;
        seg.ordinal = Number.isInteger(commitRes.ordinal) ? commitRes.ordinal : (seg.ordinal ?? null);
        seg.committedAt = nowMs();
        if (seg.ordinal && records === originRecords) segmentOrdinals.set(seg.ordinal, seg.turnId);

        rec.engaged = true;
        rec.lastError = null;
        if (rec.phase === SEGMENT_PHASES.SEGMENT_READY) {
            rec.phase = SEGMENT_PHASES.VIEWING;
        }
        rec.updatedAt = nowMs();
        persistMapToScope(scope.scopeKey, originRecords, true);
        if (resolveScope().scopeKey === scope.scopeKey) {
            if (rec.isConclusionSegment) void prepareOutcomeCopy(rec.id);
            notify(rec.phase, rec, scope.scopeKey);
        }

        return {
            ok: true,
            phase: rec.phase,
            segment: structuredClone(seg),
            turnId: seg.turnId,
            ordinal: seg.ordinal,
            choices: structuredClone(rec.choices),
            isConclusionSegment: rec.isConclusionSegment,
            pendingResolution: structuredClone(rec.pendingResolution),
            forceResolveRequired: rec.forceResolveRequired,
            forceResolveDiagnostic: structuredClone(rec.forceResolveDiagnostic),
            record: structuredClone(rec),
        };
    }

    function snapshotWriteFailed(scope, rec, persisted, stage, segmentIndex) {
        rec.phase = SEGMENT_PHASES.FAILED;
        rec.lastError = { ...persisted.error, stage, segmentIndex };
        if (resolveScope().scopeKey === scope.scopeKey) notify('failed', rec, scope.scopeKey);
        return {
            ok: false, reason: 'storage-write-error',
            mode: stage === 'custom' ? 'custom' : 'advance', phase: rec.phase,
            error: structuredClone(rec.lastError), record: structuredClone(rec),
        };
    }

    async function advanceWithAction(scope, rec, { stage, action, opts = {} }) {
        if (typeof submitSegment !== 'function') {
            return { ok: false, reason: 'submit-segment-unavailable', message: '未注入 submitSegment 回调' };
        }
        const postCombat = Boolean(action.reportId);
        if (action.checkId && (rec.pendingAction?.checkId === action.checkId || rec.segments.at(-1)?.checkId === action.checkId)) {
            return { ok: true, duplicate: true };
        }

        if (postCombat && (rec.pendingAction?.reportId === action.reportId || rec.segments.some(s => s.reportId === action.reportId))) {
            return { ok: true, duplicate: true };
        }
        if (!action.checkId && rec.segments.at(-1)?.eventCheck) {
            return { ok: false, reason: 'event-outcome-pending' };
        }
        if (rec.phase === SEGMENT_PHASES.SEGMENT_READY) {
            // 玩家经由旧楼层/目录直接点开并触发停靠栏推进时，若段落仍停在 segment-ready，先无感补齐 openSegment 转入 viewing，避免报 invalid-phase-for-action
            try {
                await openSegment(rec.id);
            } catch { /* ignore */ }
        }
        if (rec.phase !== SEGMENT_PHASES.VIEWING && !(postCombat && rec.phase === SEGMENT_PHASES.FORCE_RESOLVE_PENDING)) {
            return {
                ok: false,
                reason: 'invalid-phase-for-action',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }
        if (rec.isConclusionSegment) {
            return {
                ok: false,
                reason: 'segment-already-concluded',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        const flightKey = `${scope.scopeKey}::${rec.id}`;
        if (inFlight.has(flightKey)) {
            return { ok: false, reason: 'generation-in-progress', phase: rec.phase, record: structuredClone(rec) };
        }

        const originRecords = records;
        const myEpoch = getFlightEpoch(flightKey);
        const isInvalidated = () => getFlightEpoch(flightKey) !== myEpoch || originRecords[rec.id] !== rec;
        const nextSegmentIndex = rec.segmentIndex + 1;

        rec.engaged = true;
        rec.phase = SEGMENT_PHASES.PROCESSING;
        rec.segmentIndex = nextSegmentIndex;
        rec.pendingAction = structuredClone(action);
        rec.lastError = null;
        rec.updatedAt = nowMs();

        let playerText = opts.playerText != null ? String(opts.playerText) : String(action.text || '');
        let input = opts.input != null ? String(opts.input) : playerText;
        let turnPrompts = cloneTurnPrompts(opts.turnPrompts);
        let markerId = String(opts.markerId || makeDefaultMarkerId(rec.kind, rec.id, nextSegmentIndex));

        // 在进入异步构词/生成前先落盘 processing 态与基础 retrySnapshot，确保中途刷新可诊断并恢复重试
        rec.retrySnapshot = {
            stage,
            segmentIndex: nextSegmentIndex,
            playerText,
            input: input || playerText,
            turnPrompts,
            markerId,
            action: structuredClone(action),
            retryCount: 0,
        };
        const processingSaved = persistCurrent(scope.scopeKey);
        if (!processingSaved.ok) return snapshotWriteFailed(scope, rec, processingSaved, stage, nextSegmentIndex);
        notify('processing', rec, scope.scopeKey);

        if (!action.checkId && typeof buildTurnRequest === 'function' && (opts.playerText == null || opts.turnPrompts == null)) {
            try {
                const built = await buildTurnRequest({
                    kind: rec.kind,
                    id: rec.id,
                    stage,
                    segmentIndex: nextSegmentIndex,
                    action: structuredClone(action),
                    record: structuredClone(rec),
                });
                if (isInvalidated()) {
                    return discardedResult({ mode: stage === 'custom' ? 'custom' : 'advance' });
                }
                if (built && typeof built === 'object') {
                    if (opts.playerText == null && built.playerText != null) playerText = String(built.playerText);
                    if (opts.input == null) {
                        input = built.input != null ? String(built.input) : playerText;
                    }
                    if (opts.turnPrompts == null && Array.isArray(built.turnPrompts)) {
                        turnPrompts = cloneTurnPrompts(built.turnPrompts);
                    }
                    if (!opts.markerId && built.markerId) markerId = String(built.markerId);
                }
            } catch (err) {
                if (isInvalidated()) {
                    return discardedResult({ mode: stage === 'custom' ? 'custom' : 'advance' });
                }
                rec.phase = SEGMENT_PHASES.FAILED;
                rec.lastError = {
                    code: 'build-turn-request-failed',
                    message: normalizeText(err?.message || String(err) || '构造下一段请求失败', 240),
                    stage,
                    segmentIndex: nextSegmentIndex,
                    at: nowMs(),
                };
                rec.updatedAt = nowMs();
                persistMapToScope(scope.scopeKey, originRecords, true);
                if (resolveScope().scopeKey === scope.scopeKey) notify('failed', rec, scope.scopeKey);
                return {
                    ok: false,
                    mode: stage === 'custom' ? 'custom' : 'advance',
                    phase: rec.phase,
                    reason: rec.lastError.code,
                    error: structuredClone(rec.lastError),
                    record: structuredClone(rec),
                };
            }
        }

        if (isInvalidated()) {
            return discardedResult({ mode: stage === 'custom' ? 'custom' : 'advance' });
        }
        const requestSpec = {
            stage,
            segmentIndex: nextSegmentIndex,
            playerText,
            input: input || playerText,
            turnPrompts,
            markerId,
            action: structuredClone(action),
            retryCount: 0,
        };
        rec.retrySnapshot = structuredClone(requestSpec);
        rec.phase = SEGMENT_PHASES.GENERATING;
        rec.updatedAt = nowMs();
        const generatingSaved = persistMapToScope(scope.scopeKey, originRecords, true);
        if (!generatingSaved.ok) return snapshotWriteFailed(scope, rec, generatingSaved, stage, nextSegmentIndex);
        if (resolveScope().scopeKey === scope.scopeKey) {
            notify('generating', rec, scope.scopeKey);
        }

        const genRes = await executeGeneration({
            scope,
            originRecords,
            rec,
            requestSpec,
            externalSignal: opts.signal || null,
            expectedEpoch: myEpoch,
        });
        return {
            ...genRes,
            mode: stage === 'custom' ? 'custom' : 'advance',
        };
    }

    async function chooseOption(id, optionOrChoiceId, opts = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }

        if (rec.segments.at(-1)?.eventCheck) return { ok: false, reason: 'event-outcome-pending' };
        let option = null;
        if (typeof optionOrChoiceId === 'string') {
            option = rec.choices.find((c) => c && c.id === optionOrChoiceId) || null;
        } else if (isPlainObject(optionOrChoiceId)) {
            const matched = optionOrChoiceId.id
                ? rec.choices.find((c) => c && c.id === optionOrChoiceId.id)
                : null;
            option = matched ? { ...matched, ...optionOrChoiceId } : { ...optionOrChoiceId };
        }
        if (!option) {
            return { ok: false, reason: 'choice-not-found', message: '未找到匹配的选项' };
        }

        if (option.type === 'recruit') {
            const segment = rec.segments.at(-1);
            const meet = segment?.meets?.find(m => m.survivorId === option.id);
            if (!meet || !segment.committed || rec.phase !== SEGMENT_PHASES.VIEWING || openingChecks.has(segment)) {
                return { ok: false, reason: 'visitor-unavailable' };
            }
            openingChecks.add(segment);
            try {
                const view = await getEventCheckContext();
                if (scope.scopeKey !== resolveScope().scopeKey || records[rec.id] !== rec || segment !== rec.segments.at(-1)
                    || rec.phase !== SEGMENT_PHASES.VIEWING) return discardedResult();
                if (!view?.preview || view.ok === false || view.pendingReadError) return { ok: false, reason: 'camp-read-failed' };
                const survivor = view.preview.survivors?.byId?.[meet.survivorId];
                if (survivor?.status !== 'wild' || survivor.recruitedDay || survivor.eventCheck !== segment.checkId
                    || view.preview.eventChecks?.[segment.checkId]?.passed !== true) return { ok: false, reason: 'visitor-unavailable' };
                const gate = recruitCampGate(view.preview.camp, view.config);
                if (!gate.ok) return gate;
                const saved = await saveEventCheck(view.scope, visitorRecruitOp(survivor, true));
                if (!saved?.ok) return { ok: false, reason: 'recruit-write-failed' };
                return { ok: true, mode: 'recruit', survivorId: survivor.id };
            } finally {
                openingChecks.delete(segment);
            }
        }
        if (option.type === 'combat') {
            return { ok: true, mode: 'combat', encounter: structuredClone(option.encounter), phase: rec.phase };
        }
        const optionType = option.type === 'advance' ? 'advance' : 'settle';

        if (optionType === 'settle') {
            if (rec.phase === SEGMENT_PHASES.SEGMENT_READY) {
                try { await openSegment(rec.id); } catch { /* ignore */ }
            }
            if (rec.phase !== SEGMENT_PHASES.VIEWING && rec.phase !== SEGMENT_PHASES.FORCE_RESOLVE_PENDING) {
                return {
                    ok: false,
                    reason: 'invalid-phase-for-settle',
                    phase: rec.phase,
                    record: structuredClone(rec),
                };
            }
            const before = rec.kind === 'expedition' ? structuredClone(rec) : null;
            const ts = nowMs();
            const resolution = {
                mode: 'preset-settle',
                choiceId: String(option.id || 'choice_settle'),
                label: normalizeText(option.label || '', 64),
                desc: normalizeText(option.desc || '', 180),
                presetOutcome: normalizeText(option.presetOutcome || '', 300),
                presetEffectsSpec: normalizeText(option.presetEffectsSpec || '', 140),
                effects: isPlainObject(option.effects) ? structuredClone(option.effects) : null,
                cost: isPlainObject(option.cost) ? structuredClone(option.cost) : null,
                rawChoice: structuredClone(option),
                resolvedAt: ts,
            };
            rec.phase = SEGMENT_PHASES.RESOLVED;
            rec.resolution = resolution;
            rec.pendingAction = null;
            rec.pendingResolution = null;
            rec.lastError = null;
            rec.retrySnapshot = null;
            rec.forceResolveRequired = false;
            rec.updatedAt = ts;
            const persisted = persistCurrent(scope.scopeKey);
            if (before && !persisted.ok) {
                Object.assign(rec, before);
                return { ok: false, reason: 'storage-write-error', error: persisted.error };
            }
            notify('resolved', rec, scope.scopeKey);
            return {
                ok: true,
                mode: 'settle',
                phase: rec.phase,
                resolution: structuredClone(resolution),
                record: structuredClone(rec),
            };
        }

        const actionText = buildAdvancePlayerText(option);
        const action = {
            kind: 'advance-choice',
            choiceId: String(option.id || ''),
            label: normalizeText(option.label || actionText, 64),
            desc: normalizeText(option.desc || '', 180),
            text: actionText,
            summary: normalizeText(option.label || actionText, 48),
        };
        return advanceWithAction(scope, rec, {
            stage: 'advance-choice',
            action,
            opts: isPlainObject(opts) ? opts : {},
        });
    }

    async function requestConclusion(id) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;
        const rec = records[id];
        if (!rec) return { ok: false, reason: 'record-not-found' };
        const label = eventReturnLabel(rec) || '收束';
        const action = { kind: 'conclude', text: label, label };
        return advanceWithAction(scope, rec, { stage: action.kind, action });
    }

    async function submitCustomAction(id, text, opts = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }

        const cleanInput = String(text ?? '').trim();
        if (!cleanInput) {
            return { ok: false, reason: 'empty-custom-action', message: '自定义行动内容不能为空' };
        }

        const action = {
            kind: 'custom',
            choiceId: 'custom',
            label: rec.title,
            desc: '',
            text: cleanInput,
            summary: rec.title,
            ...(opts.reportId ? { reportId: opts.reportId } : {}),
        };
        return advanceWithAction(scope, rec, {
            stage: 'custom',
            action,
            opts: isPlainObject(opts) ? opts : {},
        });
    }

    function confirmResolution(id, extra = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }
        const allowUnopened = Boolean(extra && extra.allowUnopened === true);
        const phaseOk = rec.phase === SEGMENT_PHASES.VIEWING
            || (allowUnopened && rec.phase === SEGMENT_PHASES.SEGMENT_READY);
        if (!phaseOk || !rec.isConclusionSegment || !rec.pendingResolution) {
            return {
                ok: false,
                reason: 'no-pending-conclusion',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        const before = structuredClone(rec);
        const ts = nowMs();
        const extraData = isPlainObject(extra) ? { ...extra } : {};
        delete extraData.allowUnopened;
        const resolution = {
            mode: 'narrative-tag',
            ...structuredClone(rec.pendingResolution),
            ...extraData,
            resolvedAt: ts,
        };
        rec.phase = SEGMENT_PHASES.RESOLVED;
        rec.resolution = resolution;
        rec.pendingResolution = null;
        rec.pendingAction = null;
        rec.lastError = null;
        rec.retrySnapshot = null;
        rec.updatedAt = ts;
        const persisted = persistCurrent(scope.scopeKey);
        if (!persisted.ok) {
            Object.assign(rec, before);
            return { ok: false, reason: 'storage-write-error', error: persisted.error };
        }
        notify('resolved', rec, scope.scopeKey);
        return {
            ok: true,
            phase: rec.phase,
            resolution: structuredClone(resolution),
            record: structuredClone(rec),
        };
    }

    function forceResolve(id, resolutionInput = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }
        if (!canForceResolve(rec)) {
            return {
                ok: false,
                reason: 'invalid-phase-for-force-resolve',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }

        const payload = isPlainObject(resolutionInput) ? resolutionInput : {};
        const summary = normalizeText(payload.summary || '', 300);
        const outcome = normalizeText(payload.outcome || '', 64);
        if (!summary && !outcome) {
            return {
                ok: false,
                reason: 'missing-force-resolution-payload',
                message: '强制结案必须由调用方提供明确的 summary 或 outcome，禁止静默伪造结果',
                record: structuredClone(rec),
            };
        }

        const before = structuredClone(rec);
        const ts = nowMs();
        const resolution = {
            mode: 'force-resolved',
            summary: summary || outcome,
            outcome: outcome || 'force-resolved',
            reason: normalizeText(payload.reason || rec.forceResolveDiagnostic?.code || 'force-resolved', 80),
            effects: isPlainObject(payload.effects) ? structuredClone(payload.effects) : null,
            diagnostic: rec.forceResolveDiagnostic ? structuredClone(rec.forceResolveDiagnostic) : null,
            resolvedAt: ts,
        };

        rec.phase = SEGMENT_PHASES.RESOLVED;
        rec.forceResolved = true;
        rec.forceResolveRequired = false;
        rec.resolution = resolution;
        rec.pendingAction = null;
        rec.pendingResolution = null;
        rec.retrySnapshot = null;
        rec.lastError = null;
        rec.updatedAt = ts;
        const persisted = persistCurrent(scope.scopeKey);
        if (!persisted.ok) {
            Object.assign(rec, before);
            return { ok: false, reason: 'storage-write-error', error: persisted.error };
        }
        notify('resolved', rec, scope.scopeKey);

        return {
            ok: true,
            phase: rec.phase,
            resolution: structuredClone(resolution),
            record: structuredClone(rec),
        };
    }

    async function retry(id, overrides = {}) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        const rec = records[entityId];
        if (!rec) {
            return { ok: false, reason: 'record-not-found', message: `未找到运行记录：${entityId}` };
        }
        if (rec.phase !== SEGMENT_PHASES.FAILED) {
            return {
                ok: false,
                reason: 'record-not-failed',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }
        if (!rec.retrySnapshot) {
            return {
                ok: false,
                reason: 'missing-retry-snapshot',
                phase: rec.phase,
                record: structuredClone(rec),
            };
        }
        if (typeof submitSegment !== 'function') {
            return { ok: false, reason: 'submit-segment-unavailable', message: '未注入 submitSegment 回调' };
        }

        const flightKey = `${scope.scopeKey}::${rec.id}`;
        if (inFlight.has(flightKey)) {
            return { ok: false, reason: 'generation-in-progress', phase: rec.phase, record: structuredClone(rec) };
        }

        const ov = isPlainObject(overrides) ? overrides : {};
        const snap = rec.retrySnapshot;
        const nextRetryCount = (Number(snap.retryCount) || 0) + 1;
        const baseMarker = String(snap.markerId || makeDefaultMarkerId(rec.kind, rec.id, snap.segmentIndex)).replace(/_r\d+$/, '');
        const requestSpec = {
            stage: snap.stage || (snap.segmentIndex <= 1 ? 'opening' : 'advance'),
            segmentIndex: Number(snap.segmentIndex) || rec.segmentIndex,
            playerText: ov.playerText != null ? String(ov.playerText) : String(snap.playerText || ''),
            input: ov.input != null ? String(ov.input) : String(snap.input || snap.playerText || ''),
            turnPrompts: Array.isArray(ov.turnPrompts) ? cloneTurnPrompts(ov.turnPrompts) : cloneTurnPrompts(snap.turnPrompts),
            markerId: ov.markerId ? String(ov.markerId) : `${baseMarker}_r${nextRetryCount}`,
            action: snap.action ? structuredClone(snap.action) : null,
            retryCount: nextRetryCount,
        };

        const originRecords = records;
        const myEpoch = getFlightEpoch(flightKey);
        rec.segmentIndex = requestSpec.segmentIndex;
        rec.retrySnapshot = structuredClone(requestSpec);
        rec.phase = SEGMENT_PHASES.GENERATING;
        rec.lastError = null;
        rec.updatedAt = nowMs();
        const generatingSaved = persistCurrent(scope.scopeKey);
        if (!generatingSaved.ok) return snapshotWriteFailed(scope, rec, generatingSaved, requestSpec.stage, requestSpec.segmentIndex);
        notify('generating', rec, scope.scopeKey);

        return executeGeneration({
            scope,
            originRecords,
            rec,
            requestSpec,
            externalSignal: ov.signal || null,
            expectedEpoch: myEpoch,
        });
    }

    function abort(id, opts = {}) {
        const scope = ensureLoaded();
        const entityId = String(id || '').trim();
        const flightKey = `${scope.scopeKey}::${entityId}`;
        const discard = Boolean(opts && opts.discard === true);
        if (discard && entityId) {
            bumpFlightEpoch(flightKey);
        }
        const flight = inFlight.get(flightKey);
        if (!flight) {
            return discard
                ? { ok: true, id: entityId, abortedInFlight: false, invalidated: true }
                : { ok: false, reason: 'not-in-flight' };
        }
        if (discard) {
            inFlight.delete(flightKey);
        }
        try { flight.controller.abort(discard ? 'abandoned' : 'user-aborted'); } catch { /* ignore */ }
        return { ok: true, id: entityId, abortedInFlight: true, invalidated: discard };
    }

    function clearRecord(id) {
        const scope = ensureLoaded();
        const blocked = guardCorruptStorage();
        if (blocked) return blocked;

        const entityId = String(id || '').trim();
        if (entityId) {
            abort(entityId, { discard: true });
        }
        if (!records[entityId]) return { ok: false, reason: 'record-not-found' };
        const record = records[entityId];
        delete records[entityId];
        const persisted = persistCurrent(scope.scopeKey);
        if (!persisted.ok) {
            records[entityId] = record;
            return { ok: false, reason: 'storage-write-error', error: persisted.error };
        }
        notify('cleared', null, scope.scopeKey);
        return { ok: true, id: entityId };
    }

    function getState(id) {
        ensureLoaded();
        const entityId = String(id || '').trim();
        if (!entityId) return null;
        return records[entityId] ? structuredClone(records[entityId]) : null;
    }

    function listActive() {
        ensureLoaded();
        return Object.values(records)
            .filter((rec) => rec && rec.phase !== SEGMENT_PHASES.RESOLVED && rec.phase !== SEGMENT_PHASES.IDLE)
            .map((rec) => structuredClone(rec));
    }

    function listAll() {
        ensureLoaded();
        return Object.values(records).map((rec) => structuredClone(rec));
    }

    function isProtagonistLocked() {
        ensureLoaded();
        return Boolean(computeLockInfo(records));
    }

    function getProtagonistLockInfo() {
        ensureLoaded();
        return computeLockInfo(records);
    }

    function getLoadError() {
        ensureLoaded();
        return loadError ? structuredClone(loadError) : null;
    }

    function getStorageWriteError() {
        return lastStorageWriteError ? structuredClone(lastStorageWriteError) : null;
    }

    function getStorageKey() {
        const scope = resolveScope();
        return storageKeyFor(scope.scopeKey);
    }

    function getSnapshot() {
        const scope = ensureLoaded();
        const lockInfo = computeLockInfo(records);
        return {
            scopeKey: scope.scopeKey,
            storageKey: storageKeyFor(scope.scopeKey),
            records: structuredClone(records),
            protagonistLocked: Boolean(lockInfo),
            lockInfo,
            loadError: loadError ? structuredClone(loadError) : null,
            storageWriteError: lastStorageWriteError ? structuredClone(lastStorageWriteError) : null,
            migrationDiagnostic: migrationDiagnostic ? structuredClone(migrationDiagnostic) : null,
        };
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    return {
        start,
        openSegment,
        chooseOption,
        submitCustomAction,
        requestConclusion,
        prepareOutcomeCopy,
        confirmResolution,
        forceResolve,
        retry,
        abort,
        clearRecord,
        getState,
        isSegmentFloor(ordinal, turnId) {
            ensureLoaded();
            const saved = segmentOrdinals.get(ordinal);
            return segmentOrdinals.has(ordinal) && (!turnId || !saved || turnId === saved);
        },
        listActive,
        listAll,
        isProtagonistLocked,
        getProtagonistLockInfo,
        load,
        getLoadError,
        getStorageWriteError,
        clearCorruptStorage,
        setScope,
        getStorageKey,
        getSnapshot,
        subscribe,
    };
}
