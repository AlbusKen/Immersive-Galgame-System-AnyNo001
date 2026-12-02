// 异步外出探索面板（2026-11-25 助手裁决 / 计划第 15 节）：
// - 探索页独占酒馆零层正文并采用异步流：派遣探索时打包待提交建设 ops 与 expedition-depart op
//   调用 turnComposer.submitTurn（submitZeroLayerInput）；
// - 生成期间探索卡显示「正在探索…」（玩家可随时切去建设页或基地 NPC 互动，不被阻塞）；
// - 酒馆生成完毕后切换为「探索完成 · 点击调阅」，点击即打开 IGS 阅读器调阅正文；
// - 遇敌节点直接提供本地开战入口（combatId、敌人、助战成员）。

import { WASTELAND_HAZARD, wastelandRust, wastelandStripes } from '../igs-ui/dialog-theme-wasteland.js';

export const EXPEDITION_PANEL_STYLE_ID = 'igs-survival-expedition-panel-style';
export const EXPEDITION_PANEL_ROOT_ID = 'igs-survival-expedition-panel';

const PANEL_CSS = `
#${EXPEDITION_PANEL_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483065;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: rgba(11, 10, 8, 0.8);
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #ece3cf;
}
#${EXPEDITION_PANEL_ROOT_ID}[data-open="1"] { display: flex; }
#${EXPEDITION_PANEL_ROOT_ID} * { box-sizing: border-box; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-shell {
  width: min(860px, 100%);
  max-height: calc(100dvh - 28px);
  display: flex;
  flex-direction: column;
  border: 2px solid #161411;
  border-radius: 3px;
  background: radial-gradient(ellipse 35% 45% at 100% 100%, ${wastelandRust('.28')}, transparent 70%), linear-gradient(180deg, #302c25, #1e1b17);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  overflow: hidden;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid #4a4236;
  background: rgba(18, 16, 13, 0.8);
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-title-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-hazard { width: 16px; height: 9px; background: ${wastelandStripes(4)}; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-title { margin: 0; font-size: 14.5px; font-weight: 700; letter-spacing: 0.1em; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner {
  padding: 3px 9px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  font-size: 11.5px;
  font-weight: 600;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner[data-phase="exploring"] {
  border-color: rgba(227, 174, 47, 0.8);
  background: rgba(227, 174, 47, 0.14);
  color: ${WASTELAND_HAZARD};
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-status-banner[data-phase="ready-unread"] {
  border-color: rgba(103, 211, 135, 0.8);
  background: rgba(103, 211, 135, 0.16);
  color: #67d387;
  cursor: pointer;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-body {
  padding: 12px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-dest-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 8px;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #27231e;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 700; font-size: 13px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-meta { font-size: 11.5px; color: #b5a88f; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn {
  height: 27px;
  padding: 0 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #2b2721;
  color: #ece3cf;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn:disabled { opacity: 0.45; cursor: not-allowed; }
#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-btn[data-primary="1"] {
  border-color: rgba(227, 174, 47, 0.72);
  background: rgba(150, 72, 30, 0.44);
  color: #ffe8b5;
}
@media (max-width: 680px) {
  #${EXPEDITION_PANEL_ROOT_ID} { padding: 0; }
  #${EXPEDITION_PANEL_ROOT_ID} .igs-exp-shell { width: 100%; max-height: 100dvh; height: 100%; border: 0; border-radius: 0; }
}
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
    onOpenReader = null,
    onStartLocalCombat = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let lastView = null;
    let dispatchSeq = 0;
    let offPill = null;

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
        const dest = (lastView.config?.destinations || []).find((d) => d.id === destId);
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

        // 主角亲征：打包所有待提交建设 ops + expedition-depart op 走酒馆零层异步生成流
        if (!turnComposer || typeof turnComposer.submitTurn !== 'function') {
            return { ok: false, reason: 'turn-composer-unavailable' };
        }
        explorationStatus?.setSubmitting?.(true);
        render();
        const submitPromise = turnComposer.submitTurn({
            playerText: `整装出发前往「${dest.name}」展开实地探索。`,
            extraOps: [op],
        });
        const res = await submitPromise;
        explorationStatus?.setSubmitting?.(false);
        await refresh();
        return res;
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
            close();
            if (typeof onOpenReader === 'function') await onOpenReader();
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
            ? '正在探索…（期间可自由建设与互动）'
            : (phase === 'ready-unread' ? '探索完成 · 点击调阅正文' : '可派遣探索');

        const destinations = lastView?.ok ? (lastView.config?.destinations || []) : [];
        const activeExps = Object.values(lastView?.preview?.expeditions?.byId || {}).filter((e) => e.status === 'active');

        const activeCards = activeExps.map((exp) => `
          <div class="igs-exp-card" data-active-exp="${escapeHtml(exp.expId)}">
            <div class="igs-exp-card-top">
              <span>${escapeHtml(exp.destName)}（${exp.mode === 'led' ? '营长亲征' : '小队代行'}）</span>
              <span class="igs-exp-meta">节点 ${exp.currentNodeIndex + 1}/${exp.nodes.length}</span>
            </div>
            <div class="igs-exp-meta">队员：${escapeHtml(exp.squad.join('、'))}</div>
            ${exp.pendingEncounter ? `
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="start-combat" data-exp-id="${escapeHtml(exp.expId)}">本地开战 · ${escapeHtml(exp.pendingEncounter.enemyName)}</button>
              </div>
            ` : ''}
          </div>
        `).join('');

        const destCards = destinations.map((d) => `
          <div class="igs-exp-card" data-dest-card="${escapeHtml(d.id)}">
            <div class="igs-exp-card-top">
              <span>${escapeHtml(d.name)}</span>
              <span class="igs-exp-meta">危险 ★${d.danger} · ${d.travelSlots}段</span>
            </div>
            <div class="igs-exp-meta">${escapeHtml(d.description || '荒原搜刮点')}</div>
            <div class="igs-exp-actions">
              <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="depart-led" data-dest-id="${escapeHtml(d.id)}" ${isExploring ? 'disabled' : ''}>亲征探索（酒馆正文）</button>
              <button type="button" class="igs-exp-btn" data-exp-action="depart-delegated" data-dest-id="${escapeHtml(d.id)}">小队代行</button>
            </div>
          </div>
        `).join('');

        el.innerHTML = `
          <div class="igs-exp-shell">
            <div class="igs-exp-head">
              <div class="igs-exp-title-row">
                <span class="igs-exp-hazard"></span>
                <h3 class="igs-exp-title">外出探索</h3>
                <span class="igs-exp-status-banner" data-phase="${escapeHtml(phase)}" ${phase === 'ready-unread' ? 'data-exp-action="read-body"' : ''}>${escapeHtml(bannerText)}</span>
              </div>
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-exp-action="read-body">调阅正文</button>
                <button type="button" class="igs-exp-btn" data-exp-action="close">× 关闭</button>
              </div>
            </div>
            <div class="igs-exp-body">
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
        if (isOpen) render();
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
