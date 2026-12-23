// 异步外出探索面板（2026-11-25 助手裁决 / 计划第 15 节）：
// - 亲征先登记出发，再由共享多段运行器后台生成；小队代行仍走纯程序草稿。
// - 生成期间探索卡显示「正在探索…」（玩家可随时切去建设页或基地 NPC 互动，不被阻塞）；
// - 酒馆生成完毕后切换为「探索完成 · 点击调阅」，点击即打开 IGS 阅读器调阅正文；
// - 遇敌节点直接提供本地开战入口（combatId、敌人、助战成员）。

import { expeditionIconImg, getUiMetalTexUrl } from './camp-panel-icons.js';
import { getAvailableDestinations, resolveDestinationById } from '../../survival/expedition-planner.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';

export const EXPEDITION_PANEL_STYLE_ID = 'igs-survival-expedition-panel-style';
export const EXPEDITION_PANEL_ROOT_ID = 'igs-survival-expedition-panel';

const EXP_METAL_TEX = getUiMetalTexUrl();

const PANEL_CSS = `
#${EXPEDITION_PANEL_ROOT_ID} {
  position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh; z-index: 2147483065;
  display: none; align-items: center; justify-content: center; padding: 16px;
  background: rgba(6, 6, 5, 0.86); backdrop-filter: blur(8px); box-sizing: border-box;
  font-family: ${IGS_UI_FONT_SANS}; color: #eeeae0;
}
#${EXPEDITION_PANEL_ROOT_ID}[data-open="1"] { display: flex; }
#${EXPEDITION_PANEL_ROOT_ID} * { box-sizing: border-box; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-shell {
  width: min(880px, 100%); max-height: calc(100dvh - 28px); display: flex; flex-direction: column;
  border: 1px solid rgba(238, 234, 224, 0.32); border-radius: 0; background: #121110;
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.92); overflow: hidden;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 18px; border-bottom: 1px solid rgba(238, 234, 224, 0.16); background: #0a0a09; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-title { margin: 0; font-family: ${IGS_UI_FONT_SERIF}; font-size: 17px; font-weight: 400; letter-spacing: 0.14em; color: #f5f1e8; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner { padding: 2px 10px; border: 1px solid rgba(238, 234, 224, 0.28); font-size: 11px; font-weight: 600; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner[data-phase="exploring"] { border-color: #d49a4a; color: #d49a4a; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner[data-phase="ready-unread"] { border-color: #eeeae0; background: #eeeae0; color: #11110f; cursor: pointer; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-body { padding: 14px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-dest-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); gap: 10px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-card { display: flex; flex-direction: column; gap: 7px; padding: 11px 12px; border: 1px solid rgba(238, 234, 224, 0.18); border-left: 3px solid #c86336; background: #191816; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-family: ${IGS_UI_FONT_SERIF}; font-weight: 400; font-size: 15px; letter-spacing: 0.06em; color: #f5f1e8; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-meta { font-family: ${IGS_UI_FONT_SANS}; font-size: 12px; color: #8e887d; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 2px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn { height: 29px; padding: 0 11px; border: 1px solid rgba(238, 234, 224, 0.3); border-radius: 0; background: rgba(238, 234, 224, 0.05); color: #eeeae0; font-size: 11.5px; font-weight: 600; cursor: pointer; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn:disabled { opacity: 0.4; cursor: not-allowed; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn[data-primary="1"] { border-color: #eeeae0; border-left: 3px solid #c86336; background: #eeeae0; color: #11110f; font-weight: 700; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn[data-danger="1"] { border-color: rgba(212, 90, 74, 0.65); color: #f08c7e; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-alert { padding: 7px 10px; border: 1px solid rgba(212, 90, 74, 0.55); background: rgba(212, 90, 74, 0.12); color: #f4b6ad; font-size: 12px; line-height: 1.5; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-confirm { padding: 8px 10px; border: 1px solid rgba(212, 154, 74, 0.6); background: rgba(212, 154, 74, 0.12); color: #f0d7a8; font-size: 12px; line-height: 1.5; display: flex; flex-direction: column; gap: 6px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-notice { padding: 6px 10px; border: 1px solid rgba(238, 234, 224, 0.24); background: rgba(238, 234, 224, 0.06); color: #eeeae0; font-size: 12px; }
@media (max-width: 680px) { #${EXPEDITION_PANEL_ROOT_ID} { padding: 0; } #${EXPEDITION_PANEL_ROOT_ID} .igs-exp-shell { width: 100%; max-height: 100dvh; height: 100%; border: 0; } }
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function createExpeditionPanel({
    global = globalThis.window || globalThis,
    replayCampWithDrafts = null,
    turnComposer = null,
    draftsStore = null,
    explorationStatus = null,
    getExpeditionRuntime = null,
    segmentRunner = null,
    onSubmitBackgroundExpeditionTurn = null,
    getProtagonistBusyLock = null,
    onRetryBackgroundExpeditionTurn = null,
    onFallbackSettleExpedition = null,
    onOpenReader = null,
    onStartLocalCombat = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let lastView = null;
    let dispatchSeq = 0;
    let offPill = null;
    let pendingRetreatExpId = null;
    let actionNotice = '';
    let actionBusy = false;

    function doc() {
        try { return global && global.document ? global.document : null; } catch { return null; }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(EXPEDITION_PANEL_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = EXPEDITION_PANEL_STYLE_ID;
            st.textContent = PANEL_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = EXPEDITION_PANEL_ROOT_ID;
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    async function dispatchExpedition(destId, { mode = 'led', squad = [] } = {}) {
        if (!lastView || !lastView.ok) return { ok: false, reason: 'view-not-ready' };
        const dest = resolveDestinationById(lastView.preview, lastView.config, destId);
        if (!dest) return { ok: false, reason: 'destination-not-found' };

        const expId = `exp_${Date.now().toString(36)}_${++dispatchSeq}`;
        const op = {
            v: 1,
            op: 'expedition-depart',
            expId,
            leader: mode === 'delegated' ? (squad[0] || 'm2') : 'lead',
            squad: mode === 'delegated' ? squad : ['lead', ...squad],
            destId,
        };

        if (mode === 'delegated') {
            // 小队代行走纯程序草稿队列，不占酒馆零层正文
            if (!draftsStore || !lastView.scope) return { ok: false, reason: 'drafts-unavailable' };
            const res = await draftsStore.enqueueOp(lastView.scope, op, { source: 'expedition-panel' });
            await refresh();
            return res;
        }

        // 主角亲征：先检查主角锁（营地事件进行中 / 待继续观看 / 失败待处理 / 设施使用中一律禁止亲征）
        if (typeof getProtagonistBusyLock === 'function') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                actionNotice = '主角正在忙，无法进行探索';
                render();
                return { ok: false, reason: 'protagonist-locked', lock: busyLock, message: actionNotice };
            }
        }

        const enqueued = await draftsStore.enqueueOp(lastView.scope, op, { source: 'expedition-panel' });
        if (!enqueued.ok) return enqueued;
        await refresh();
        const run = onSubmitBackgroundExpeditionTurn({ expId, departure: true });
        await refresh();
        const result = await run;
        await refresh();
        return result;
    }

    async function finishAction() {
        try {
            await refresh();
        } finally {
            actionBusy = false;
            if (isOpen) render();
        }
    }

    async function handleClick(event) {
        const btn = event.target?.closest?.('[data-exp-action]');
        if (!btn) {
            if (event.target === root) close();
            return;
        }
        const action = btn.getAttribute('data-exp-action');
        if (action === 'close') {
            close();
            return;
        }
        if (action === 'read-body') {
            if (typeof onOpenReader === 'function') {
                const res = await onOpenReader(btn.getAttribute('data-exp-id'));
                if (res && res.ok === false) {
                    actionNotice = res.message || `无法调阅正文（${res.reason || 'unknown'}）`;
                    render();
                    return;
                }
            }
            close();
            return;
        }
        if (action === 'retry-turn') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            actionNotice = '正在重试现场推进…';
            render();
            try {
                const res = typeof onRetryBackgroundExpeditionTurn === 'function'
                    ? await onRetryBackgroundExpeditionTurn(expId)
                    : { ok: false, reason: 'retry-handler-unavailable' };
                actionNotice = res && res.ok !== false
                    ? '现场推进已恢复并完成。'
                    : (res?.message || res?.guidance || `重试失败（${res?.reason || 'unknown'}）`);
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'fallback-settle' || action === 'fast-forward-return') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            actionNotice = '正在按本地探索结算返营…';
            render();
            try {
                let res;
                if (typeof onFallbackSettleExpedition === 'function') {
                    res = await onFallbackSettleExpedition(expId);
                } else if (draftsStore && lastView?.scope) {
                    res = await draftsStore.enqueueOp(lastView.scope, {
                        v: 1,
                        op: 'expedition-return',
                        expId,
                        outcome: 'returned',
                        summary: action === 'fallback-settle'
                            ? '现场通讯中断，已按本地探索保底结算并安全返营。'
                            : '快进完成本次探索并安全返营。',
                    }, { source: 'expedition-panel' });
                } else {
                    res = { ok: false, reason: 'fallback-settle-unavailable' };
                }
                pendingRetreatExpId = null;
                actionNotice = res && res.ok !== false
                    ? '已按本地探索结算返营，物资与回岗已登记。'
                    : (res?.message || `结算返营失败（${res?.reason || 'unknown'}）`);
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'retreat-request') {
            const expId = btn.getAttribute('data-exp-id');
            pendingRetreatExpId = expId || null;
            actionNotice = '';
            render();
            return;
        }
        if (action === 'retreat-cancel') {
            pendingRetreatExpId = null;
            render();
            return;
        }
        if (action === 'retreat-confirm') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            try {
                if (segmentRunner?.getState(expId)) {
                    const res = await onFallbackSettleExpedition(expId);
                    actionNotice = res.ok ? '小队已撤离返营。' : res.message;
                } else if (!draftsStore || !lastView?.scope) {
                    actionNotice = '当前草稿库不可用，无法登记撤回。';
                } else {
                    const res = await draftsStore.enqueueOp(lastView.scope, {
                        v: 1,
                        op: 'expedition-return',
                        expId,
                        outcome: 'retreated',
                        summary: '中途紧急撤回营地',
                    }, { source: 'expedition-panel-retreat' });
                    actionNotice = res && res.ok !== false
                        ? '已登记紧急撤回（全营士气 -3，小队已折返整顿）。'
                        : (res?.message || `撤回失败（${res?.reason || 'unknown'}）`);
                }
                pendingRetreatExpId = null;
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'depart-led') {
            const destId = btn.getAttribute('data-dest-id');
            void dispatchExpedition(destId, { mode: 'led' });
            return;
        }
        if (action === 'depart-delegated') {
            const destId = btn.getAttribute('data-dest-id');
            void dispatchExpedition(destId, { mode: 'delegated', squad: ['m2'] });
            return;
        }
        if (action === 'start-combat') {
            const expId = btn.getAttribute('data-exp-id');
            const exp = lastView?.preview?.expeditions?.byId?.[expId];
            if (exp?.pendingEncounter && typeof onStartLocalCombat === 'function') {
                await onStartLocalCombat({
                    ...exp.pendingEncounter,
                    kind: 'expedition',
                    expId: exp.expId,
                    squad: Array.isArray(exp.squad) ? exp.squad : ['lead'],
                    destName: exp.destName || '',
                });
            }
        }
    }

    function render() {
        const el = ensureMounted();
        if (!el) return;
        const pillState = explorationStatus?.getState?.() || { phase: 'idle', label: '空闲' };
        const isExploring = pillState.phase === 'exploring' || Boolean(turnComposer?.isSubmitting?.());
        const phase = isExploring ? 'exploring' : pillState.phase;
        const bannerText = phase === 'exploring'
            ? '探险进行中'
            : (phase === 'ready-unread' ? '探险归来 · 查看战报' : '待命');

        const hasRegionsState = Boolean(lastView?.preview && typeof lastView.preview === 'object' && lastView.preview.regions && typeof lastView.preview.regions === 'object');
        const destinations = lastView?.ok
            ? getAvailableDestinations(lastView.preview, lastView.config, { includeAllStatic: !hasRegionsState })
            : [];
        const activeExps = Object.values(lastView?.preview?.expeditions?.byId || {}).filter((e) => e.status === 'active');

        const activeCards = activeExps.map((exp) => {
            const runtime = typeof getExpeditionRuntime === 'function' ? getExpeditionRuntime(exp.expId) : null;
            const isFailed = runtime?.status === 'failed';
            const isSubmitting = runtime?.status === 'submitting';
            const confirmingRetreat = pendingRetreatExpId === exp.expId;
            return `
          <div class="igs-exp-card" data-active-exp="${escapeHtml(exp.expId)}">
            <div class="igs-exp-card-top">
              <span>${escapeHtml(exp.destName)}（${exp.mode === 'led' ? '营长亲征' : '小队代行'}）</span>
              <span class="igs-exp-meta">节点 ${exp.currentNodeIndex + 1}/${exp.nodes.length}${isSubmitting ? ' · 现场推进中…' : (isFailed ? ' · 现场推进失败' : '')}</span>
            </div>
            <div class="igs-exp-meta">队员：${escapeHtml(exp.squad.join('、'))}</div>
            ${isFailed ? `
              <div class="igs-exp-alert" data-exp-error="${escapeHtml(exp.expId)}">
                后台推进失败：${escapeHtml(runtime.error || runtime.reason || '未知错误')}。可重试现场推进，或直接按本地探索结算返营以避免卡死。
              </div>
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="retry-turn" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>重试现场推进</button>
                <button type="button" class="igs-exp-btn" data-exp-action="fallback-settle" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>按本地探索结算返营</button>
              </div>
            ` : ''}
            ${exp.pendingEncounter ? `
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="start-combat" data-exp-id="${escapeHtml(exp.expId)}">遇敌开战 · ${escapeHtml(exp.pendingEncounter.enemyName)}</button>
              </div>
            ` : ''}
            ${exp.mode === 'led' ? `
              <div class="igs-exp-actions">
                ${!isFailed ? `<button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="fast-forward-return" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>快进/推进至返营</button>` : ''}
                <button type="button" class="igs-exp-btn" data-exp-action="read-body" data-exp-id="${escapeHtml(exp.expId)}" ${isSubmitting ? 'disabled' : ''}>${runtime?.status === 'ready' ? '继续观看' : '调阅现场'}</button>
                ${!confirmingRetreat ? `<button type="button" class="igs-exp-btn" data-danger="1" data-exp-action="retreat-request" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>紧急撤回</button>` : ''}
              </div>
            ` : ''}
            ${confirmingRetreat ? `
              <div class="igs-exp-confirm" data-retreat-confirm-box="${escapeHtml(exp.expId)}">
                <div>确认紧急撤回「${escapeHtml(exp.destName)}」？紧急撤回将导致全营士气 -3，并按已耗时段扣除小队成员体能与精力。</div>
                <div class="igs-exp-actions">
                  <button type="button" class="igs-exp-btn" data-danger="1" data-exp-action="retreat-confirm" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>确认撤回（士气 -3）</button>
                  <button type="button" class="igs-exp-btn" data-exp-action="retreat-cancel" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>取消</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
        }).join('');

        const leadBusyLock = typeof getProtagonistBusyLock === 'function'
            ? getProtagonistBusyLock(lastView?.preview)
            : null;
        const destCards = destinations.map((d) => {
            const ringNum = Number(d.ring) || 1;
            const ringLabel = ringNum === 1 ? '近郊 R1' : (ringNum === 2 ? '中环 R2' : '禁区 R3');
            const progress = Math.max(0, Math.min(100, Math.round(Number(d.progress) || 0)));
            const traitsText = Array.isArray(d.traitDefs) && d.traitDefs.length
                ? d.traitDefs.map((t) => t.shortLabel || t.name).filter(Boolean).join(' · ')
                : '';
            return `
          <div class="igs-exp-card" data-dest-card="${escapeHtml(d.id)}" data-ring="${ringNum}">
            <div class="igs-exp-card-top">
              <span>${escapeHtml(d.name)}</span>
              <span class="igs-exp-meta">${escapeHtml(ringLabel)} · 危险 ★${d.danger} · ${d.travelSlots}段</span>
            </div>
            <div class="igs-exp-meta">${escapeHtml(d.description || '荒原搜刮点')}${traitsText ? ` · [${escapeHtml(traitsText)}]` : ''} · 探索度 ${progress}%${d.firstExploreBonusAvailable ? ' · ✨首探富矿 ×1.4' : ''}</div>
            <div class="igs-exp-actions">
              <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="depart-led" data-dest-id="${escapeHtml(d.id)}" ${(isExploring || leadBusyLock) ? 'disabled' : ''}${leadBusyLock ? ` title="${escapeHtml(leadBusyLock.message || '主角忙碌中')}"` : ''}>${leadBusyLock ? '主角忙碌中' : '亲征探索'}</button>
              <button type="button" class="igs-exp-btn" data-exp-action="depart-delegated" data-dest-id="${escapeHtml(d.id)}">小队代行</button>
            </div>
          </div>
        `;
        }).join('');

        el.innerHTML = `
          <div class="igs-exp-shell">
            <div class="igs-exp-head">
              <div class="igs-exp-title-row">
                ${expeditionIconImg(22, '')}
                <h3 class="igs-exp-title">外出探索</h3>
                <span class="igs-exp-status-banner" data-phase="${escapeHtml(phase)}" ${phase === 'ready-unread' ? 'data-exp-action="read-body"' : ''}>${escapeHtml(bannerText)}</span>
              </div>
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-exp-action="read-body">调阅正文</button>
                <button type="button" class="igs-exp-btn" data-exp-action="close">× 关闭</button>
              </div>
            </div>
            <div class="igs-exp-body">
              ${actionNotice ? `<div class="igs-exp-notice" data-exp-notice="1">${escapeHtml(actionNotice)}</div>` : ''}
              ${activeCards ? `<div>${activeCards}</div>` : ''}
              <div class="igs-exp-dest-grid">${destCards || '<div class="igs-exp-meta">未加载目的地目录</div>'}</div>
            </div>
          </div>
        `;
    }

    async function refresh(opts = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (typeof replayCampWithDrafts === 'function') {
            lastView = await replayCampWithDrafts(opts);
        }
        if (isOpen && !actionBusy) render();
        return lastView;
    }

    async function open(opts = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        isOpen = true;
        el.setAttribute('data-open', '1');
        return refresh(opts);
    }

    function close() {
        isOpen = false;
        if (root) root.setAttribute('data-open', '0');
        return { ok: true };
    }

    if (explorationStatus && typeof explorationStatus.subscribe === 'function') {
        offPill = explorationStatus.subscribe(() => {
            if (isOpen && !destroyed) render();
        });
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (typeof offPill === 'function') { try { offPill(); } catch { /* ignore */ } }
        if (root) {
            root.removeEventListener('click', handleClick);
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        refresh,
        dispatchExpedition,
        destroy,
    };
}
