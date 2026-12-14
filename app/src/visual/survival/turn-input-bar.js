// 生存版最小可用输入框（显示“N 项待提交”与零层状态门禁提示）。
// 严格遵守 Z3：不拦截、不隐藏宿主 #send_textarea 的 Enter；宿主 Enter 发送后待提交草稿保留，面板持续提示“N 项待提交”。

import { IGS_UI_FONT_SANS } from '../../styles/ui-material.js';

const STYLE_ID = 'igs-survival-turn-bar-style';
const ROOT_ID = 'igs-survival-turn-bar';

const TURN_BAR_CSS = `
#${ROOT_ID} {
  display: flex; flex-direction: column; gap: 7px; padding: 10px 12px;
  border: 1px solid rgba(238, 234, 224, 0.24); border-left: 3px solid #c86336; border-radius: 0;
  background: #121110; color: #eeeae0; font-family: ${IGS_UI_FONT_SANS}; font-size: 13px; box-sizing: border-box;
}
#${ROOT_ID} .igs-surv-turn-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
#${ROOT_ID} .igs-surv-pending-badge { display: inline-flex; align-items: center; padding: 2px 9px; border: 1px solid rgba(200, 99, 54, 0.55); background: rgba(200, 99, 54, 0.14); color: #df8a57; font-weight: 600; }
#${ROOT_ID} .igs-surv-status-note { color: #8e887d; font-size: 12px; }
#${ROOT_ID} .igs-surv-turn-row { display: flex; gap: 8px; align-items: flex-end; }
#${ROOT_ID} textarea[data-survival-turn-input] {
  flex: 1; min-height: 44px; max-height: 120px; resize: vertical; padding: 7px 10px;
  border: 1px solid rgba(238, 234, 224, 0.24); border-radius: 0; background: #090908; color: #eeeae0; font: inherit; box-sizing: border-box;
}
#${ROOT_ID} textarea[data-survival-turn-input]:focus { outline: none; border-color: #eeeae0; }
#${ROOT_ID} button[data-survival-turn-submit] {
  padding: 9px 18px; border: 1px solid #eeeae0; border-left: 3px solid #c86336; border-radius: 0;
  background: #eeeae0; color: #11110f; font: inherit; font-weight: 700; letter-spacing: 0.08em; cursor: pointer; white-space: nowrap;
}
#${ROOT_ID} button[data-survival-turn-submit]:disabled { opacity: 0.4; cursor: not-allowed; }
`.trim();

export function createTurnInputBar({
    global = globalThis.window || globalThis,
    turnComposer,
    logicalSource,
    draftsStore,
} = {}) {
    let root = null;
    let mounted = false;
    let destroyed = false;
    let offLogical = null;
    let offDrafts = null;
    let lastState = { count: 0, status: 'published', guidance: '', submitting: false, lastMessage: '' };

    function doc() {
        return global && global.document ? global.document : null;
    }

    function ensureStyle(d) {
        if (!d || !d.head || d.getElementById(STYLE_ID)) return;
        const style = d.createElement('style');
        style.id = STYLE_ID;
        style.textContent = TURN_BAR_CSS;
        d.head.appendChild(style);
    }

    function applyStateToDom() {
        if (!root) return;
        const badge = root.querySelector('[data-survival-pending-badge]');
        const note = root.querySelector('[data-survival-status-note]');
        const btn = root.querySelector('[data-survival-turn-submit]');
        if (badge) {
            badge.textContent = `${lastState.count} 项待提交`;
            badge.setAttribute('data-pending-count', String(lastState.count));
        }
        const blocked = lastState.status !== 'published' || lastState.submitting;
        if (note) {
            note.textContent = lastState.submitting
                ? '正在提交零层回合…'
                : (lastState.guidance || lastState.lastMessage || '');
        }
        if (btn) {
            btn.disabled = blocked;
            btn.textContent = lastState.submitting ? '提交中…' : '提交回合';
        }
    }

    async function refresh() {
        if (destroyed || !turnComposer || typeof turnComposer.getPendingSummary !== 'function') return lastState;
        const summary = await turnComposer.getPendingSummary();
        if (destroyed) return lastState;
        lastState = {
            ...lastState,
            count: summary.ok ? summary.count : lastState.count,
            status: summary.status || 'unavailable',
            guidance: summary.guidance || (summary.ok ? '' : `暂不可提交（${summary.reason || 'not-ready'}）`),
            submitting: Boolean(turnComposer.isSubmitting?.()),
        };
        applyStateToDom();
        return { ...lastState };
    }

    async function handleSubmit() {
        if (destroyed || !turnComposer) return { ok: false, reason: 'composer-missing' };
        const inputEl = root?.querySelector('[data-survival-turn-input]');
        const playerText = inputEl ? String(inputEl.value || '') : '';
        lastState.submitting = true;
        lastState.lastMessage = '';
        applyStateToDom();
        try {
            const res = await turnComposer.submitTurn({ playerText });
            if (res.ok) {
                if (inputEl) inputEl.value = '';
                lastState.lastMessage = '回合已发布';
            } else {
                lastState.lastMessage = res.guidance || res.message || `提交未完成（${res.reason || 'unknown'}）`;
            }
            return res;
        } finally {
            lastState.submitting = false;
            await refresh();
        }
    }

    function mount(container = null) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const d = doc();
        if (!d) return { ok: false, reason: 'no-document' };
        ensureStyle(d);
        const host = container || d.body;
        if (!host) return { ok: false, reason: 'no-mount-target' };
        if (root && root.parentNode) root.parentNode.removeChild(root);

        root = d.createElement('div');
        root.id = ROOT_ID;
        root.setAttribute('data-survival-turn-bar', '1');
        root.innerHTML = [
            '<div class="igs-surv-turn-head">',
            '  <span class="igs-surv-pending-badge" data-survival-pending-badge data-pending-count="0">0 项待提交</span>',
            '  <span class="igs-surv-status-note" data-survival-status-note></span>',
            '</div>',
            '<div class="igs-surv-turn-row">',
            '  <textarea data-survival-turn-input placeholder="输入行动…"></textarea>',
            '  <button type="button" data-survival-turn-submit>提交回合</button>',
            '</div>',
        ].join('');

        const btn = root.querySelector('[data-survival-turn-submit]');
        const inputEl = root.querySelector('[data-survival-turn-input]');
        btn?.addEventListener('click', () => { void handleSubmit(); });
        inputEl?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
                ev.preventDefault();
                void handleSubmit();
            }
        });

        host.appendChild(root);
        mounted = true;

        if (!offLogical && logicalSource && typeof logicalSource.subscribe === 'function') {
            offLogical = logicalSource.subscribe(() => { void refresh(); });
        }
        if (!offDrafts && draftsStore && typeof draftsStore.subscribe === 'function') {
            offDrafts = draftsStore.subscribe(() => { void refresh(); });
        }

        void refresh();
        return { ok: true, element: root };
    }

    function unmount() {
        if (root && root.parentNode) root.parentNode.removeChild(root);
        root = null;
        mounted = false;
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (typeof offLogical === 'function') { try { offLogical(); } catch { /* ignore */ } }
        if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
        offLogical = null;
        offDrafts = null;
        unmount();
    }

    return {
        mount,
        unmount,
        refresh,
        submit: handleSubmit,
        getState: () => ({ ...lastState, mounted }),
        destroy,
    };
}
