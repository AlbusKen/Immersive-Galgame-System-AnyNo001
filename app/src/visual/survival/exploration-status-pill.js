// 异步探索正文状态入口（2026-11-25 助手裁决）：
// - 酒馆零层正在生成探索正文时（status = preparing/busy 或提交在途）：显示「正在探索…」，不阻塞建设与角色互动；
// - 生成完毕且新回合落地后：切换为「探索完成 · 点击调阅」，点击即调用 IGS 废土锈铁阅读器查看本次正文；
// - 已阅或初始态：显示低调的「阅读正文」胶囊，随时可打开回看，并附带待提交草稿计数提示；
// - 异常或未启用零层：展示简明引导状态。

export const EXPLORATION_PILL_STYLE_ID = 'igs-survival-explore-pill-style';
export const EXPLORATION_PILL_ROOT_ID = 'igs-survival-explore-pill';

const EXPLORATION_PILL_CSS = `
#${EXPLORATION_PILL_ROOT_ID} {
  position: fixed;
  right: 14px;
  bottom: 84px;
  z-index: 2147482900;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(320px, calc(100vw - 24px));
  padding: 7px 12px;
  border: 1px solid rgba(186, 134, 62, 0.52);
  border-radius: 3px;
  background: linear-gradient(180deg, rgba(59, 55, 47, 0.95), rgba(34, 31, 26, 0.96));
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 232, 194, 0.1);
  color: #ece3cf;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.3;
  cursor: pointer;
  user-select: none;
  box-sizing: border-box;
  transition: border-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
}
#${EXPLORATION_PILL_ROOT_ID}:hover {
  border-color: #e3ae2f;
  transform: translateY(-1px);
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="exploring"] {
  border-color: rgba(227, 174, 47, 0.85);
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="ready-unread"] {
  border-color: #e3ae2f;
  box-shadow: 0 0 0 1px rgba(227, 174, 47, 0.4), 0 6px 18px rgba(0, 0, 0, 0.5);
  background: linear-gradient(180deg, rgba(84, 64, 34, 0.97), rgba(45, 36, 23, 0.97));
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="attention"] {
  border-color: rgba(214, 96, 74, 0.85);
  color: #f6c9be;
}
#${EXPLORATION_PILL_ROOT_ID} .igs-surv-pill-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: #8f826c;
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="exploring"] .igs-surv-pill-dot {
  background: #e3ae2f;
  box-shadow: 0 0 8px rgba(227, 174, 47, 0.85);
  animation: igs-surv-pill-pulse 1.15s ease-in-out infinite;
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="ready-unread"] .igs-surv-pill-dot {
  background: #67d387;
  box-shadow: 0 0 8px rgba(103, 211, 135, 0.85);
}
#${EXPLORATION_PILL_ROOT_ID}[data-explore-phase="attention"] .igs-surv-pill-dot {
  background: #df6a54;
}
#${EXPLORATION_PILL_ROOT_ID} .igs-surv-pill-label {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${EXPLORATION_PILL_ROOT_ID} .igs-surv-pill-sub {
  padding: 1px 6px;
  border-radius: 2px;
  border: 1px solid rgba(227, 174, 47, 0.35);
  background: rgba(20, 18, 15, 0.65);
  color: #e3ae2f;
  font-size: 11px;
  white-space: nowrap;
}
@keyframes igs-surv-pill-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.78); }
}
@media (max-width: 640px) {
  #${EXPLORATION_PILL_ROOT_ID} {
    right: 10px;
    bottom: 72px;
    padding: 6px 10px;
    font-size: 11.5px;
  }
}
`.trim();

export function createExplorationStatusPill({
    global = globalThis.window || globalThis,
    logicalSource = null,
    turnComposer = null,
    draftsStore = null,
    onOpenReader = null,
} = {}) {
    let root = null;
    let mounted = false;
    let destroyed = false;
    let offSource = null;
    let offDrafts = null;
    let sawExploring = false;
    let lastKnownHeadId = null;
    let lastScopeKey = '';
    let readHeadId = null;
    let pendingCount = 0;

    let state = {
        phase: 'idle', // 'idle' | 'exploring' | 'ready-unread' | 'attention'
        label: '阅读正文',
        subLabel: '',
        turnCount: 0,
        headTurnId: null,
        status: 'waiting',
        pendingCount: 0,
        unread: false,
    };

    const listeners = new Set();

    function notify() {
        const snap = getState();
        for (const fn of [...listeners]) {
            try { fn(snap); } catch { /* ignore */ }
        }
    }

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function ensureStyle(d) {
        if (!d || !d.head || d.getElementById(EXPLORATION_PILL_STYLE_ID)) return;
        const style = d.createElement('style');
        style.id = EXPLORATION_PILL_STYLE_ID;
        style.textContent = EXPLORATION_PILL_CSS;
        d.head.appendChild(style);
    }

    function renderDom() {
        if (!root) return;
        root.setAttribute('data-explore-phase', state.phase);
        root.setAttribute('data-explore-unread', state.unread ? '1' : '0');
        root.setAttribute('data-pending-count', String(state.pendingCount));
        const labelEl = root.querySelector('[data-explore-pill-label]');
        const subEl = root.querySelector('[data-explore-pill-sub]');
        if (labelEl) labelEl.textContent = state.label;
        if (subEl) {
            if (state.subLabel) {
                subEl.textContent = state.subLabel;
                subEl.style.display = '';
            } else {
                subEl.textContent = '';
                subEl.style.display = 'none';
            }
        }
    }

    function recompute(snap) {
        const submitting = Boolean(turnComposer && typeof turnComposer.isSubmitting === 'function' && turnComposer.isSubmitting());
        if (!snap || snap.ok !== true) {
            const isDisabled = Boolean(snap && snap.modeDisabled);
            const isWaiting = !snap || snap.state === 'waiting';
            state = {
                phase: isWaiting ? 'idle' : 'attention',
                label: isDisabled ? '零层未启用' : (isWaiting ? '连接零层…' : '零层读取异常'),
                subLabel: pendingCount > 0 ? `${pendingCount} 项待同步` : '',
                turnCount: 0,
                headTurnId: null,
                status: snap?.status || snap?.state || 'waiting',
                pendingCount,
                unread: false,
            };
            renderDom();
            notify();
            return getState();
        }

        const scopeKey = `${snap.sessionId || ''}|${snap.branchId || ''}`;
        const headTurnId = snap.headTurnId ?? null;
        const turnCount = Array.isArray(snap.turns) ? snap.turns.length : 0;

        // 切换会话或分支时重置已阅基线（把当前分支 head 视为初始基线，避免一进入就误报“刚探索完成”）
        if (scopeKey !== lastScopeKey) {
            lastScopeKey = scopeKey;
            lastKnownHeadId = headTurnId;
            readHeadId = headTurnId;
            sawExploring = false;
        }

        const isBusy = submitting || snap.status === 'preparing' || snap.status === 'busy';
        if (isBusy) {
            sawExploring = true;
            state = {
                phase: 'exploring',
                label: '正在探索…',
                subLabel: pendingCount > 0 ? `${pendingCount} 项待同步` : '可继续建设',
                turnCount,
                headTurnId,
                status: snap.status,
                pendingCount,
                unread: false,
            };
            renderDom();
            notify();
            return getState();
        }

        if (snap.status === 'recovery-required') {
            sawExploring = false;
            state = {
                phase: 'attention',
                label: '零层待恢复',
                subLabel: '请到数据库面板确认',
                turnCount,
                headTurnId,
                status: snap.status,
                pendingCount,
                unread: false,
            };
            renderDom();
            notify();
            return getState();
        }

        // 回到 published：检测是否产生了新的未读探索回合
        const headAdvanced = Boolean(headTurnId && headTurnId !== lastKnownHeadId);
        if (headAdvanced) {
            lastKnownHeadId = headTurnId;
        }
        const hasUnread = Boolean(headTurnId && headTurnId !== readHeadId && (sawExploring || headAdvanced));
        if (hasUnread) {
            sawExploring = false;
            state = {
                phase: 'ready-unread',
                label: '探索完成 · 点击调阅',
                subLabel: turnCount > 0 ? `#${turnCount}` : '新正文',
                turnCount,
                headTurnId,
                status: snap.status,
                pendingCount,
                unread: true,
            };
        } else {
            sawExploring = false;
            const baseLabel = turnCount > 0 ? `阅读正文 · #${turnCount}` : '阅读开场白';
            state = {
                phase: 'idle',
                label: baseLabel,
                subLabel: pendingCount > 0 ? `${pendingCount} 项待同步` : '',
                turnCount,
                headTurnId,
                status: snap.status,
                pendingCount,
                unread: false,
            };
        }
        renderDom();
        notify();
        return getState();
    }

    async function refreshPendingCount(snapOverride = null) {
        if (destroyed) return;
        const snap = snapOverride || (logicalSource && typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null);
        if (turnComposer && typeof turnComposer.getPendingSummary === 'function' && snap && snap.ok === true) {
            try {
                const summary = await turnComposer.getPendingSummary(snap);
                if (!destroyed && summary && summary.ok) {
                    pendingCount = Number(summary.count) || 0;
                }
            } catch { /* ignore */ }
        }
        if (!destroyed) recompute(snap);
    }

    function markRead(turnId = null) {
        const target = turnId || state.headTurnId || lastKnownHeadId;
        if (target) {
            readHeadId = target;
            lastKnownHeadId = target;
        }
        sawExploring = false;
        const cached = logicalSource && typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null;
        return recompute(cached);
    }

    function setSubmitting(active) {
        if (active) sawExploring = true;
        const cached = logicalSource && typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null;
        return recompute(cached);
    }

    async function handleClick() {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (state.phase === 'attention') {
            return { ok: false, reason: state.status || 'attention' };
        }
        if (typeof onOpenReader !== 'function') {
            return { ok: false, reason: 'reader-opener-missing' };
        }
        const res = await onOpenReader();
        if (res && res.ok !== false && state.headTurnId) {
            markRead(state.headTurnId);
        }
        return res;
    }

    function mount(container = null) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const d = doc();
        if (!d) return { ok: false, reason: 'no-document' };
        ensureStyle(d);
        const host = container || d.body;
        if (!host) return { ok: false, reason: 'no-mount-target' };
        if (root && root.parentNode) root.parentNode.removeChild(root);

        root = d.createElement('button');
        root.type = 'button';
        root.id = EXPLORATION_PILL_ROOT_ID;
        root.setAttribute('data-survival-explore-pill', '1');
        root.innerHTML = [
            '<span class="igs-surv-pill-dot" aria-hidden="true"></span>',
            '<span class="igs-surv-pill-label" data-explore-pill-label></span>',
            '<span class="igs-surv-pill-sub" data-explore-pill-sub style="display:none"></span>',
        ].join('');
        root.addEventListener('click', () => { void handleClick(); });

        host.appendChild(root);
        mounted = true;
        renderDom();
        return { ok: true, element: root };
    }

    function unmount() {
        if (root && root.parentNode) root.parentNode.removeChild(root);
        root = null;
        mounted = false;
    }

    function getState() {
        return { ...state, mounted, destroyed };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    if (logicalSource && typeof logicalSource.subscribe === 'function') {
        offSource = logicalSource.subscribe((ev) => {
            if (destroyed) return;
            recompute(ev);
            void refreshPendingCount(ev);
        });
    }
    if (draftsStore && typeof draftsStore.subscribe === 'function') {
        offDrafts = draftsStore.subscribe(() => {
            if (destroyed) return;
            void refreshPendingCount();
        });
    }

    const initialCached = logicalSource && typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null;
    recompute(initialCached);

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } }
        if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
        offSource = null;
        offDrafts = null;
        unmount();
        const d = doc();
        const style = d && d.getElementById(EXPLORATION_PILL_STYLE_ID);
        if (style && style.parentNode) style.parentNode.removeChild(style);
        listeners.clear();
    }

    return {
        mount,
        unmount,
        markRead,
        setSubmitting,
        click: handleClick,
        refresh: () => refreshPendingCount(),
        getState,
        subscribe,
        destroy,
    };
}
