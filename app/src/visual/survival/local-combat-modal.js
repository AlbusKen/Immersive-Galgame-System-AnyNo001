// 轻量废土本地回合制战斗弹窗（修复 P0：「本地开战」与「亲自迎战」真交互真落账，0 SVG）：
// 支持远征遇敌（onStartLocalCombat）与营地袭击亲自迎战（onStartRaidCombat），
// 实时展示主角缝合立绘、敌方状态与战术行动，战后幂等生成标准 combat-report op 写入 draftsStore。

import { WASTELAND_HAZARD, wastelandRust, wastelandStripes } from '../igs-ui/dialog-theme-wasteland.js';
import { IGS_UI_FONT_SANS } from '../../styles/ui-material.js';

export const LOCAL_COMBAT_STYLE_ID = 'igs-survival-local-combat-style';
export const LOCAL_COMBAT_ROOT_ID = 'igs-survival-local-combat';

const COMBAT_CSS = `
#${LOCAL_COMBAT_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483080;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(10, 8, 7, 0.84);
  box-sizing: border-box;
  font-family: ${IGS_UI_FONT_SANS};
  color: #ece3cf;
}
#${LOCAL_COMBAT_ROOT_ID}[data-open="1"] { display: flex; }
#${LOCAL_COMBAT_ROOT_ID} * { box-sizing: border-box; }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-shell {
  width: min(760px, 100%);
  max-height: calc(100dvh - 32px);
  display: flex;
  flex-direction: column;
  border: 2px solid #df6a54;
  border-radius: 3px;
  background: radial-gradient(ellipse 40% 50% at 100% 100%, ${wastelandRust('.36')}, transparent 72%), linear-gradient(180deg, #2b241f 0%, #191613 100%);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.78);
  overflow: hidden;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid #523b32;
  background: rgba(20, 15, 13, 0.92);
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-title-row { display: flex; align-items: center; gap: 8px; }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-hazard { width: 18px; height: 9px; background: ${wastelandStripes(4)}; }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-title { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: 0.08em; color: #ffdfd5; }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-arena {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  padding: 14px;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-card {
  padding: 12px;
  border: 1px solid #4a4236;
  border-radius: 3px;
  background: rgba(26, 22, 18, 0.9);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-card[data-side="enemy"] { border-color: rgba(223, 106, 84, 0.6); }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-portrait {
  width: 100%;
  height: 190px;
  object-fit: contain;
  border-radius: 2px;
  background: radial-gradient(circle at 50% 45%, rgba(76, 62, 48, 0.45), rgba(16, 14, 12, 0.95));
  border: 1px solid #3c342b;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-enemy-emblem {
  width: 100%;
  height: 190px;
  border-radius: 2px;
  border: 1px solid rgba(223, 106, 84, 0.45);
  background: radial-gradient(circle at 50% 40%, rgba(140, 44, 30, 0.42), rgba(20, 14, 12, 0.96));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-hpbar {
  width: 100%;
  height: 10px;
  border-radius: 2px;
  background: #141210;
  border: 1px solid #463d33;
  overflow: hidden;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-hpfill { height: 100%; transition: width 0.2s ease; }
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-log {
  margin: 0 14px;
  padding: 9px 11px;
  height: 112px;
  overflow-y: auto;
  border: 1px solid #463d33;
  border-radius: 2px;
  background: #14120f;
  font-size: 12px;
  line-height: 1.6;
  color: #d6cab2;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border-top: 1px solid #463d33;
  background: rgba(16, 14, 12, 0.92);
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-btn {
  height: 34px;
  padding: 0 13px;
  border: 1.5px solid #564c3e;
  border-radius: 2px;
  background: #2b2620;
  color: #ece3cf;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-btn[data-primary="1"] {
  border-color: rgba(227, 174, 47, 0.85);
  background: rgba(150, 72, 30, 0.6);
  color: #fff2ce;
  font-weight: 700;
}
#${LOCAL_COMBAT_ROOT_ID} .igs-lc-btn[data-danger="1"] {
  border-color: rgba(223, 106, 84, 0.85);
  background: rgba(142, 42, 30, 0.56);
  color: #ffe0d8;
}
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function deterministicRoll(seed, min, max) {
    let h = 2166136261 >>> 0;
    const s = String(seed);
    for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return min + (h % Math.max(1, max - min + 1));
}

export function createLocalCombatModal({
    global = globalThis.window || globalThis,
    draftsStore = null,
    getScope = null,
    spriteProvider = null,
    onCombatSettled = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let battle = null;

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(LOCAL_COMBAT_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = LOCAL_COMBAT_STYLE_ID;
            st.textContent = COMBAT_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = LOCAL_COMBAT_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', '本地战术交火');
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function render() {
        const el = ensureMounted();
        if (!el || !battle) return;
        const pPct = Math.max(0, Math.round((battle.playerHp / battle.playerMaxHp) * 100));
        const ePct = Math.max(0, Math.round((battle.enemyHp / battle.enemyMaxHp) * 100));

        el.innerHTML = `
          <div class="igs-lc-shell">
            <div class="igs-lc-head">
              <div class="igs-lc-title-row">
                <span class="igs-lc-hazard"></span>
                <h2 class="igs-lc-title">${escapeHtml(battle.kind === 'raid' ? '营地迎战' : '战术交火')} · 第 ${battle.round} 回合</h2>
              </div>
              <span style="font-size:12px;color:#e4b668;font-weight:600;">${escapeHtml(battle.settled ? battle.outcomeLabel : '交火中')}</span>
            </div>

            <div class="igs-lc-arena">
              <div class="igs-lc-card" data-side="player">
                ${battle.playerPortrait ? `<img class="igs-lc-portrait" src="${escapeHtml(battle.playerPortrait)}" alt="${escapeHtml(battle.playerName)}" />` : ''}
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;">
                  <span>${escapeHtml(battle.playerName)}</span>
                  <span>HP ${battle.playerHp}/${battle.playerMaxHp}</span>
                </div>
                <div class="igs-lc-hpbar"><div class="igs-lc-hpfill" style="width:${pPct}%;background:#67d387;"></div></div>
                <div style="font-size:11.5px;color:#b5a88f;">掩体 +${battle.defenseBonus} · 急救药 ${battle.medsAvailable}</div>
              </div>

              <div class="igs-lc-card" data-side="enemy">
                <div class="igs-lc-enemy-emblem">
                  <div style="font-size:20px;font-weight:700;letter-spacing:0.12em;color:#ffb4a2;">${escapeHtml(battle.enemyName)}</div>
                  <div style="font-size:12px;color:#e2a898;">威胁 ${battle.enemyThreat}</div>
                </div>
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;">
                  <span>${escapeHtml(battle.enemyName)}</span>
                  <span>HP ${battle.enemyHp}/${battle.enemyMaxHp}</span>
                </div>
                <div class="igs-lc-hpbar"><div class="igs-lc-hpfill" style="width:${ePct}%;background:#df6a54;"></div></div>
              </div>
            </div>

            <div class="igs-lc-log">
              ${battle.logs.map((l) => `<div>• ${escapeHtml(l)}</div>`).join('')}
            </div>

            <div class="igs-lc-actions">
              ${battle.settled ? `
                <button type="button" class="igs-lc-btn" data-primary="1" data-lc-action="close">返回</button>
              ` : `
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  <button type="button" class="igs-lc-btn" data-primary="1" data-lc-action="strike">点射</button>
                  <button type="button" class="igs-lc-btn" data-danger="1" data-lc-action="heavy">猛攻</button>
                  <button type="button" class="igs-lc-btn" data-lc-action="heal" ${battle.medsAvailable <= 0 ? 'disabled' : ''}>包扎 (-1药)</button>
                  <button type="button" class="igs-lc-btn" data-lc-action="flee">撤离</button>
                </div>
                <button type="button" class="igs-lc-btn" data-lc-action="quick-resolve">快速结算</button>
              `}
            </div>
          </div>
        `;
    }

    async function settleAndCommit(outcome) {
        if (!battle || battle.settled) return;
        battle.settled = true;
        battle.outcome = outcome;
        battle.outcomeLabel = { victory: '击退敌军', defeat: '负伤失利', flee: '战术撤离' }[outcome] || outcome;

        const hpLost = Math.max(0, battle.playerMaxHp - battle.playerHp);
        const wounds = [];
        if (hpLost >= 15) {
            wounds.push({
                survivorId: 'lead',
                delta: -hpLost,
                severity: hpLost >= 45 ? 'major' : 'minor',
                label: hpLost >= 45 ? '枪擦伤（中伤）' : '划伤挫伤（轻伤）',
            });
        }
        const used = [];
        if (battle.medsUsed > 0) used.push({ resource: 'medicine', amount: battle.medsUsed });

        const reportOp = {
            v: 1,
            op: 'combat-report',
            combatId: battle.combatId,
            reportId: `rep_${battle.combatId}_${Date.now()}`,
            outcome,
            used,
            wounds,
            growth: outcome === 'victory' ? [{ survivorId: 'lead', stat: 'dex', delta: 1 }] : [],
        };

        if (draftsStore && typeof draftsStore.enqueueOp === 'function' && typeof getScope === 'function') {
            const scope = await getScope();
            if (scope) {
                await draftsStore.enqueueOp(scope, reportOp, { source: 'local-combat-modal' });
            }
        }
        battle.logs.push(`【战报落账】结果：${battle.outcomeLabel}${hpLost > 0 ? `（生命损失 ${hpLost}）` : '（无重伤）'}。`);
        render();
        if (typeof onCombatSettled === 'function') {
            try { await onCombatSettled(reportOp); } catch { /* ignore */ }
        }
    }

    async function runRound(mode) {
        if (!battle || battle.settled) return;
        battle.round += 1;
        const seed = `${battle.combatId}|r${battle.round}|${mode}`;

        if (mode === 'flee') {
            const chip = deterministicRoll(seed + '|flee', 4, 12);
            battle.playerHp = Math.max(10, battle.playerHp - chip);
            battle.logs.push(`你利用掩体拉烟撤离，撤退途中擦伤损失 ${chip} 点生命。`);
            await settleAndCommit('flee');
            return;
        }

        if (mode === 'heal' && battle.medsAvailable > 0) {
            battle.medsAvailable -= 1;
            battle.medsUsed += 1;
            const healAmt = 26;
            battle.playerHp = Math.min(battle.playerMaxHp, battle.playerHp + healAmt);
            battle.logs.push(`你迅速用止血绷带处理创口，恢复 ${healAmt} 点生命。`);
        } else {
            const pDmg = mode === 'heavy'
                ? deterministicRoll(seed + '|p', 22, 34)
                : deterministicRoll(seed + '|p', 14, 24);
            battle.enemyHp = Math.max(0, battle.enemyHp - pDmg);
            battle.logs.push(mode === 'heavy'
                ? `你顶着火力倾泻压制射击，重创「${battle.enemyName}」 ${pDmg} 点生命！`
                : `你依托掩体稳健点射，命中「${battle.enemyName}」造成 ${pDmg} 点伤害。`);
        }

        if (battle.enemyHp <= 0) {
            battle.logs.push(`「${battle.enemyName}」阵脚溃散，仓皇撤离现场！`);
            await settleAndCommit('victory');
            return;
        }

        const rawEnemyDmg = deterministicRoll(seed + '|e', 8, 16) + Math.floor(battle.enemyThreat / 6);
        const extraRisk = mode === 'heavy' ? 5 : 0;
        const mitigated = Math.max(3, rawEnemyDmg + extraRisk - Math.floor(battle.defenseBonus / 4));
        battle.playerHp = Math.max(0, battle.playerHp - mitigated);
        battle.logs.push(`「${battle.enemyName}」反击扫射，掩体抵消部分火力后你损失 ${mitigated} 点生命。`);

        if (battle.playerHp <= 0) {
            battle.playerHp = 5;
            battle.logs.push('伤势过重，你被迫退回防线后方重整！');
            await settleAndCommit('defeat');
            return;
        }
        render();
    }

    async function handleClick(ev) {
        const btn = ev.target?.closest?.('[data-lc-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-lc-action');
        if (action === 'close') {
            close();
            return;
        }
        if (action === 'quick-resolve') {
            while (battle && !battle.settled && battle.round < 12) {
                await runRound('strike');
            }
            return;
        }
        if (['strike', 'heavy', 'heal', 'flee'].includes(action)) {
            await runRound(action);
        }
    }

    async function open({
        kind = 'expedition',
        combatId = `cbt_${Date.now()}`,
        enemyName = '废土暴徒',
        enemyThreat = 18,
        defenseBonus = 0,
        playerName = '主角',
        playerSurvivor = null,
        medsAvailable = 2,
    } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        let playerPortrait = '';
        if (spriteProvider && typeof spriteProvider.resolveAsync === 'function') {
            try {
                const res = await spriteProvider.resolveAsync(playerName, '紧张', { survivor: playerSurvivor });
                playerPortrait = res?.url || '';
            } catch { /* ignore */ }
        }
        const threat = Math.max(10, Number(enemyThreat) || 18);
        battle = {
            kind,
            combatId: String(combatId),
            enemyName: String(enemyName || '废土暴徒'),
            enemyThreat: threat,
            defenseBonus: Math.max(0, Number(defenseBonus) || 0),
            playerName: String(playerName || '主角'),
            playerPortrait,
            playerMaxHp: 100,
            playerHp: 100,
            enemyMaxHp: 45 + Math.round(threat * 1.4),
            enemyHp: 45 + Math.round(threat * 1.4),
            medsAvailable: Math.max(0, Number(medsAvailable) || 0),
            medsUsed: 0,
            round: 1,
            settled: false,
            outcome: null,
            outcomeLabel: '',
            logs: [`遭遇「${enemyName}」（威胁 ${threat}）！请选择本回合战术动作，或一键快速结算。`],
        };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'dom-unavailable' };
        isOpen = true;
        el.setAttribute('data-open', '1');
        render();
        return { ok: true, combatId: battle.combatId };
    }

    function close() {
        isOpen = false;
        if (root) root.setAttribute('data-open', '0');
        return { ok: true };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (root) {
            root.removeEventListener('click', handleClick);
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        getState: () => ({ open: isOpen, battle: battle ? { ...battle } : null }),
        destroy,
    };
}
