// 生存版营地面板 UI（计划第 12 节）：
// - 俯视环形地形底图 + 建筑厚涂立牌 + 地块详情（建造/升级/取消/派工） + 资源与士气 HUD + 待提交操作列表；
// - 全部采用正规 WebP 游戏美术素材，零 SVG 简笔画；
// - 遵循纯程序即时部署原则（2026-11-25 助手裁决）：
//   面板基于「已发布血统 + surv-drafts 本地草稿」叠加态实时渲染，所有操作写草稿即刻重算生效，
//   不触发酒馆 AI、绝不被探索 busy 阻塞；下次派遣探索时自动打包进 <surv-turn> 归档。

import {
    abilityEfficiencyMultiplier,
    applyBuildStart,
    applyBuildUpgrade,
    getBuildingDefsMap,
    getResourceDefsMap,
} from '../../survival/camp-engine.js';
import { TIME_SLOTS } from '../../survival/clock.js';
import { CAMP_EDICTS, getEdictDef, listPendingRaids } from '../../survival/edict-raid-engine.js';
import { buildingArtImg, resourceArtImg, tileArtImg, uiArtImg } from './camp-panel-icons.js';
import { renderRingMapHtml } from './camp-panel-map.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID, CAMP_PANEL_STYLE_ID } from './camp-panel-style.js';

const ABILITY_LABEL = Object.freeze({
    str: '力量 STR',
    dex: '敏捷 DEX',
    con: '体质 CON',
    int: '智力 INT',
    wis: '感知 WIS',
    cha: '魅力 CHA',
});

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function round1(n) {
    return Math.round(Number(n || 0) * 10) / 10;
}

function formatNumber(n) {
    const num = Number(n || 0);
    return Number.isInteger(num) ? String(num) : String(round1(num));
}

function cloneCampForProbe(camp) {
    return JSON.parse(JSON.stringify(camp));
}

// 估算当前配置下各资源的每日净产出/消耗（仅用于 HUD 速览）
export function estimateDailyNet(camp, config, difficultyId = null) {
    const net = {};
    for (const r of config?.resources || []) net[r.id] = 0;
    const diff = difficultyId ? config?.difficulty?.[difficultyId] : Object.values(config?.difficulty || {})[0];
    const resMult = Number(diff?.resourceMult) || 1;
    const consumeMult = Number(diff?.consumeMult) || 1;
    const workFactor = Math.max(0.25, 1 - (Number(camp?.workPenalty) || 0));
    const bDefs = getBuildingDefsMap(config);

    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        if (!lvDef) continue;
        const mult = (Number(lot.efficiencyMult) || 0) * resMult * workFactor;
        for (const [resId, amt] of Object.entries(lvDef.effects?.produce || {})) {
            if (Object.prototype.hasOwnProperty.call(net, resId)) {
                net[resId] += (Number(amt) || 0) * mult;
            }
        }
        for (const [resId, amt] of Object.entries(lvDef.upkeep || {})) {
            if (Object.prototype.hasOwnProperty.call(net, resId)) {
                net[resId] -= Number(amt) || 0;
            }
        }
    }

    const members = Math.max(1, Number(camp?.memberCount) || 1);
    for (const r of config?.resources || []) {
        if (r.dailyConsumePerMember > 0) {
            net[r.id] -= r.dailyConsumePerMember * members * consumeMult;
        }
    }

    for (const k of Object.keys(net)) net[k] = round1(net[k]);
    return net;
}

// 解析当前营地可用于派工的成员名单（s13 幸存者系统接入前自动生成默认成员占位）
export function resolveCampRoster(state, getAbilityScore) {
    const out = [];
    const seen = new Set();
    const byId = state?.survivors?.byId || {};
    for (const [id, surv] of Object.entries(byId)) {
        if (surv && surv.status && surv.status !== 'member') continue;
        seen.add(id);
        out.push({ id, name: surv?.name || id });
    }
    for (const survId of Object.keys(state?.camp?.assignments || {})) {
        if (seen.has(survId)) continue;
        seen.add(survId);
        out.push({ id: survId, name: survId === 'lead' ? '营长（主角）' : `成员 ${survId}` });
    }
    const targetCount = Math.max(1, Number(state?.camp?.memberCount) || 2);
    for (let idx = 1; out.length < targetCount; idx += 1) {
        const id = idx === 1 && !seen.has('lead') ? 'lead' : `m${idx}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, name: id === 'lead' ? '营长（主角）' : `幸存者 #${idx}` });
    }
    return out.map((m) => ({
        ...m,
        abilityScore: (key) => {
            if (typeof getAbilityScore === 'function') {
                const v = getAbilityScore(m.id, key);
                if (Number.isFinite(v)) return v;
            }
            const s = byId[m.id]?.abilities?.[key];
            return Number.isFinite(s) ? s : 10;
        },
    }));
}

// 格式化单条待提交 op 的简洁中文标签
export function formatPendingOpLabel(op, config) {
    const bDefs = getBuildingDefsMap(config);
    const lotLabel = (lotId) => config?.lots?.find((l) => l.id === lotId)?.label || lotId;
    const bName = (bId) => bDefs.get(bId)?.name || bId;
    if (!op || typeof op !== 'object') return '未知操作';
    switch (op.op) {
        case 'build-start':
            return `开工 · ${bName(op.buildingId)}（${lotLabel(op.lotId)}）`;
        case 'build-upgrade':
            return `升级 · ${lotLabel(op.lotId)}`;
        case 'build-cancel':
            return `取消施工 · ${lotLabel(op.lotId)}`;
        case 'assign': {
            const isBuild = String(op.post || '').startsWith('build:');
            const target = isBuild ? `施工 ${lotLabel(op.post.slice(6))}` : `值守 ${lotLabel(op.post)}`;
            return `派工 · ${op.survivorId} → ${target}`;
        }
        case 'unassign':
            return `撤回 · ${op.survivorId}`;
        case 'clock':
            return `推进时段 +${op.advance}${op.reason ? `（${op.reason}）` : ''}`;
        case 'trade':
            return `交易 · ${op.give} → ${op.take}`;
        case 'edict':
            return `法令 · ${getEdictDef(op.edictId).name}`;
        case 'raid-respond':
            return op.mode === 'fight-in-person'
                ? `袭击 · 亲自迎战（${op.raidId}）`
                : `袭击 · 防线迎击（${op.raidId}）`;
        default:
            return `${op.op}`;
    }
}

function summarizeEffects(lvDef, resDefs) {
    const eff = lvDef?.effects || {};
    const tags = [];
    if (eff.capacity?.beds) tags.push(`床位 +${eff.capacity.beds}`);
    if (eff.defense) tags.push(`防御 +${eff.defense}`);
    if (eff.heal) tags.push(`医疗 +${eff.heal}`);
    if (eff.morale) tags.push(`士气 ${eff.morale > 0 ? '+' : ''}${eff.morale}`);
    if (Number.isInteger(eff.unlock?.ring)) tags.push(`解锁 R${eff.unlock.ring}`);
    for (const [resId, amt] of Object.entries(eff.produce || {})) {
        const rName = resDefs.get(resId)?.name || resId;
        tags.push(`日产 ${rName}+${amt}`);
    }
    if (lvDef?.workerSlots > 0) tags.push(`工位 ${lvDef.workerSlots}`);
    return tags;
}

function renderCostPills(cost, currentResources, resDefs) {
    const entries = Object.entries(cost || {}).filter(([, v]) => Number(v) > 0);
    if (!entries.length) return '<span class="igs-camp-kv-pill">免费</span>';
    return entries.map(([resId, amt]) => {
        const def = resDefs.get(resId);
        const have = Number(currentResources?.[resId]) || 0;
        const lack = have + 1e-9 < Number(amt);
        return `<span class="igs-camp-kv-pill" data-lack="${lack ? '1' : '0'}">${resourceArtImg(def?.icon || resId, 16, 'igs-camp-mini-art')} ${escapeHtml(def?.name || resId)} ${formatNumber(amt)}</span>`;
    }).join('');
}

export function createCampPanel({
    global = globalThis.window || globalThis,
    logicalSource = null,
    draftsStore = null,
    replayCampWithDrafts = null,
    getAbilityScore = null,
    onOpenReader = null,
    onStartRaidCombat = null,
} = {}) {
    let root = null;
    let launcher = null;
    let isOpen = false;
    let destroyed = false;
    let selectedLotId = null;
    let lastView = null;
    let stickyReplayOptions = {};
    let toastTimer = null;
    let offSource = null;
    let offDrafts = null;
    let refreshSeq = 0;

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function ensureStyle(d) {
        if (!d || !d.head || d.getElementById(CAMP_PANEL_STYLE_ID)) return;
        const style = d.createElement('style');
        style.id = CAMP_PANEL_STYLE_ID;
        style.textContent = CAMP_PANEL_CSS;
        d.head.appendChild(style);
    }

    function showToast(message, tone = 'info') {
        if (!root) return;
        const el = root.querySelector('[data-camp-toast]');
        if (!el) return;
        el.textContent = String(message || '');
        el.setAttribute('data-tone', tone);
        el.setAttribute('data-show', '1');
        if (toastTimer != null) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastTimer = null;
            if (el) el.setAttribute('data-show', '0');
        }, 2400);
        toastTimer?.unref?.();
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        ensureStyle(d);
        if (!root) {
            root = d.createElement('div');
            root.id = CAMP_PANEL_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', '营地建设面板');
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            d.body.appendChild(root);
        }
        return root;
    }

    async function enqueueCampOp(op, successText) {
        if (!lastView || !lastView.ok || !lastView.scope) {
            showToast('营地快照尚未就绪', 'bad');
            return { ok: false, reason: 'camp-view-not-ready' };
        }
        if (!draftsStore || typeof draftsStore.enqueueOp !== 'function') {
            showToast('草稿存储不可用', 'bad');
            return { ok: false, reason: 'drafts-store-unavailable' };
        }
        const res = await draftsStore.enqueueOp(lastView.scope, op, { source: 'camp-panel' });
        if (!res.ok) {
            showToast(res.message || res.reason || '操作入队失败', 'bad');
            return res;
        }
        await refresh();
        if (lastView?.pendingRejected?.length) {
            const lastRej = lastView.pendingRejected[lastView.pendingRejected.length - 1];
            if (lastRej && lastRej.op?.op === op.op) {
                if (res.id) await draftsStore.removeOp(lastView.scope, res.id);
                await refresh();
                showToast(lastRej.message || lastRej.reason || '操作被规则拒收', 'bad');
                return { ok: false, reason: lastRej.reason, message: lastRej.message };
            }
        }
        if (successText) showToast(successText, 'info');
        return { ok: true, id: res.id };
    }

    async function handleClick(event) {
        const target = event.target?.closest?.('[data-camp-action], [data-camp-select-lot]');
        if (!target) {
            if (event.target === root) close();
            return;
        }

        const selectLot = target.getAttribute('data-camp-select-lot');
        if (selectLot) {
            selectedLotId = selectLot;
            renderCurrentView();
            return;
        }

        const action = target.getAttribute('data-camp-action');
        if (!action) return;

        if (action === 'close') {
            close();
            return;
        }
        if (action === 'open-reader') {
            if (typeof onOpenReader === 'function') await onOpenReader();
            return;
        }
        if (action === 'clock-advance') {
            const steps = Math.max(1, Math.min(4, Number(target.getAttribute('data-steps')) || 1));
            const reason = target.getAttribute('data-reason') || (steps === 1 ? '营地休整' : '结束今日');
            await enqueueCampOp({ v: 1, op: 'clock', advance: steps, reason }, `${reason}（+${steps} 段）`);
            return;
        }
        if (action === 'build-start') {
            const lotId = target.getAttribute('data-lot-id');
            const buildingId = target.getAttribute('data-building-id');
            const name = target.getAttribute('data-building-name') || buildingId;
            await enqueueCampOp({ v: 1, op: 'build-start', lotId, buildingId }, `已开工：${name}`);
            return;
        }
        if (action === 'build-upgrade') {
            const lotId = target.getAttribute('data-lot-id');
            const buildingId = target.getAttribute('data-building-id')
                || lastView?.preview?.camp?.lots?.[lotId]?.building?.buildingId;
            const nextLevel = Number(target.getAttribute('data-next-level'))
                || ((lastView?.preview?.camp?.lots?.[lotId]?.building?.level || 1) + 1);
            await enqueueCampOp({ v: 1, op: 'build-upgrade', lotId, buildingId, level: nextLevel }, '已开始升级');
            return;
        }
        if (action === 'set-edict') {
            const edictId = target.getAttribute('data-edict-id') || 'none';
            const edict = getEdictDef(edictId);
            await enqueueCampOp({ v: 1, op: 'edict', edictId: edict.id }, `已切换法令：${edict.name}`);
            return;
        }
        if (action === 'raid-auto') {
            const raidId = target.getAttribute('data-raid-id');
            if (!raidId) return;
            await enqueueCampOp({ v: 1, op: 'raid-respond', raidId, mode: 'defend-auto' }, '已下达防线迎击指令');
            return;
        }
        if (action === 'raid-fight') {
            const raidId = target.getAttribute('data-raid-id');
            const combatId = target.getAttribute('data-combat-id') || undefined;
            if (!raidId) return;
            const res = await enqueueCampOp(
                { v: 1, op: 'raid-respond', raidId, mode: 'fight-in-person', ...(combatId ? { combatId } : {}) },
                '已进入亲自迎战部署',
            );
            if (res.ok && typeof onStartRaidCombat === 'function') {
                const raid = lastView?.preview?.raids?.byId?.[raidId] || null;
                await onStartRaidCombat({ raidId, combatId: raid?.combatId || combatId, encounter: raid?.encounter || null });
            }
            return;
        }
        if (action === 'build-cancel') {
            const lotId = target.getAttribute('data-lot-id');
            await enqueueCampOp({ v: 1, op: 'build-cancel', lotId }, '已取消施工并退还资源');
            return;
        }
        if (action === 'assign-worker') {
            const post = target.getAttribute('data-post');
            const select = root?.querySelector(`[data-camp-assign-select="${post}"]`);
            const survivorId = select ? String(select.value || '').trim() : '';
            if (!survivorId) {
                showToast('请先选择可指派的成员', 'bad');
                return;
            }
            await enqueueCampOp({ v: 1, op: 'assign', survivorId, post }, `已指派 ${survivorId}`);
            return;
        }
        if (action === 'unassign-worker') {
            const survivorId = target.getAttribute('data-survivor-id');
            if (!survivorId) return;
            await enqueueCampOp({ v: 1, op: 'unassign', survivorId }, `已撤回 ${survivorId}`);
            return;
        }
        if (action === 'remove-draft') {
            const itemId = target.getAttribute('data-draft-id');
            if (!itemId || !lastView?.scope || !draftsStore) return;
            await draftsStore.removeOp(lastView.scope, itemId);
            await refresh();
            showToast('已撤销该待提交操作', 'info');
        }
    }

    function renderLotDetailHtml(view) {
        const { config, preview } = view;
        const camp = preview.camp;
        const clock = preview.clock;
        const lotIds = Object.keys(camp.lots || {});
        if (!selectedLotId || !camp.lots[selectedLotId]) {
            selectedLotId = lotIds.find((id) => camp.lots[id].ring === 1 && !camp.lots[id].building)
                || lotIds[0]
                || null;
        }
        const lot = selectedLotId ? camp.lots[selectedLotId] : null;
        if (!lot) {
            return '<div class="igs-camp-section"><div class="igs-camp-section-title">暂无可选地块</div></div>';
        }

        const bDefs = getBuildingDefsMap(config);
        const resDefs = getResourceDefsMap(config);
        const roster = resolveCampRoster(preview, getAbilityScore);
        const assignments = camp.assignments || {};

        let headThumbHtml;
        if (!lot.unlocked) {
            headThumbHtml = tileArtImg('locked', 24, 'igs-camp-head-art');
        } else if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            headThumbHtml = buildingArtImg(lot.building.buildingId, bDef?.category, 24, 'igs-camp-head-art');
        } else if (lot.project) {
            const pDef = bDefs.get(lot.project.buildingId);
            headThumbHtml = buildingArtImg(lot.project.buildingId, pDef?.category, 24, 'igs-camp-head-art');
        } else {
            headThumbHtml = tileArtImg('empty', 24, 'igs-camp-head-art');
        }

        const lotHeader = `
          <div class="igs-camp-section-head">
            <div class="igs-camp-section-title">
              ${headThumbHtml}
              <span>${escapeHtml(lot.label || lot.id)}</span>
            </div>
            <span class="igs-camp-tag" data-tone="${lot.unlocked ? 'accent' : 'bad'}">R${lot.ring} · ${lot.unlocked ? '已解锁' : '未解锁'}</span>
          </div>
        `;

        // 1. 未解锁外环
        if (!lot.unlocked) {
            return `
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-feature-banner">
                  ${tileArtImg('locked', 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <span class="igs-camp-tag" data-tone="bad">封锁区域 · R${lot.ring}</span>
                    <div class="igs-camp-reason">需升级围墙解锁至第 ${lot.ring} 环（当前已解锁 R${camp.unlockedRing}）</div>
                  </div>
                </div>
              </div>
            `;
        }

        const blocks = [];

        // 2. 在建 / 升级中项目
        if (lot.project && lot.project.status === 'building') {
            const proj = lot.project;
            const pDef = bDefs.get(proj.buildingId);
            const buildPost = `build:${lot.id}`;
            const activeWorkers = Array.isArray(proj.workers) ? proj.workers : [];
            const refundRate = proj.progress === 0 ? '100%' : '50%';
            const candidates = roster.filter((m) => assignments[m.id] !== buildPost);

            const workerRows = activeWorkers.length
                ? activeWorkers.map((wId) => {
                    const m = roster.find((x) => x.id === wId) || { id: wId, name: wId, abilityScore: () => 10 };
                    const score = m.abilityScore('str');
                    const mult = abilityEfficiencyMultiplier(score);
                    return `
                      <div class="igs-camp-worker-row">
                        <span class="igs-camp-worker-info">${uiArtImg('hammer', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">STR ${score} · ×${mult.toFixed(2)}</span></span>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(wId)}">撤回</button>
                      </div>
                    `;
                }).join('')
                : '<div class="igs-camp-reason">当前无人施工，跨日将顺延（保留已有进度）</div>';

            const assignBar = candidates.length
                ? `
                  <div class="igs-camp-assign-bar">
                    <select class="igs-camp-select" data-camp-assign-select="${escapeHtml(buildPost)}">
                      ${candidates.map((m) => {
                          const score = m.abilityScore('str');
                          const mult = abilityEfficiencyMultiplier(score);
                          const cur = assignments[m.id] ? `（原：${assignments[m.id]}）` : '（闲置）';
                          return `<option value="${escapeHtml(m.id)}">${escapeHtml(`${m.name} · STR ${score} ×${mult.toFixed(2)} ${cur}`)}</option>`;
                      }).join('')}
                    </select>
                    <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="assign-worker" data-post="${escapeHtml(buildPost)}">指派施工</button>
                  </div>
                `
                : '';

            blocks.push(`
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-feature-banner">
                  ${buildingArtImg(proj.buildingId, pDef?.category, 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row">
                      <span class="igs-camp-tag" data-tone="accent">${proj.kind === 'upgrade' ? '升级施工中' : '新建施工中'}：${escapeHtml(pDef?.name || proj.buildingId)} Lv.${proj.targetLevel}</span>
                      <span class="igs-camp-tag">进度 ${proj.progress}/${proj.buildDays} 天</span>
                      <span class="igs-camp-tag">日建造力 ${formatNumber(proj.buildPower)}</span>
                    </div>
                  </div>
                </div>
                <div class="igs-camp-worker-list">${workerRows}</div>
                ${assignBar}
                <div>
                  <button type="button" class="igs-camp-btn" data-variant="danger" data-camp-action="build-cancel" data-lot-id="${escapeHtml(lot.id)}">取消施工（退还 ${refundRate}）</button>
                </div>
              </div>
            `);
        }

        // 3. 已建成建筑详情 + 生产岗派工 + 升级入口
        if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            const curLv = lot.building.level || 1;
            const lvDef = bDef?.levels?.[curLv - 1];
            const nextLvDef = bDef?.levels?.[curLv] || null;
            const slots = Number(lvDef?.workerSlots) || 0;
            const abKey = bDef?.ability || 'str';
            const effectTags = summarizeEffects(lvDef, resDefs);

            let workerSection = '';
            if (slots > 0) {
                const post = lot.id;
                const activeWorkers = Array.isArray(lot.workers) ? lot.workers : [];
                const candidates = roster.filter((m) => assignments[m.id] !== post);
                const rows = activeWorkers.length
                    ? activeWorkers.map((wId) => {
                        const m = roster.find((x) => x.id === wId) || { id: wId, name: wId, abilityScore: () => 10 };
                        const score = m.abilityScore(abKey);
                        const mult = abilityEfficiencyMultiplier(score);
                        return `
                          <div class="igs-camp-worker-row">
                            <span class="igs-camp-worker-info">${uiArtImg('people', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">${ABILITY_LABEL[abKey] || abKey} ${score} · ×${mult.toFixed(2)}</span></span>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(wId)}">撤回</button>
                          </div>
                        `;
                    }).join('')
                    : '<div class="igs-camp-reason">暂无值守人员（当前效率 ×0.00）</div>';

                const assignBar = activeWorkers.length < slots && candidates.length
                    ? `
                      <div class="igs-camp-assign-bar">
                        <select class="igs-camp-select" data-camp-assign-select="${escapeHtml(post)}">
                          ${candidates.map((m) => {
                              const score = m.abilityScore(abKey);
                              const mult = abilityEfficiencyMultiplier(score);
                              const cur = assignments[m.id] ? `（原：${assignments[m.id]}）` : '（闲置）';
                              return `<option value="${escapeHtml(m.id)}">${escapeHtml(`${m.name} · ${abKey.toUpperCase()} ${score} ×${mult.toFixed(2)} ${cur}`)}</option>`;
                          }).join('')}
                        </select>
                        <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="assign-worker" data-post="${escapeHtml(post)}">派工值守</button>
                      </div>
                    `
                    : '';

                workerSection = `
                  <div class="igs-camp-kv-row">
                    <span class="igs-camp-tag" data-tone="${lot.efficiencyMult > 0 ? 'good' : 'bad'}">岗位 ${activeWorkers.length}/${slots} · 效率 ×${Number(lot.efficiencyMult || 0).toFixed(2)}</span>
                    <span class="igs-camp-tag">关联属性：${ABILITY_LABEL[abKey] || abKey}</span>
                  </div>
                  <div class="igs-camp-worker-list">${rows}</div>
                  ${assignBar}
                `;
            }

            let upgradeSection = '';
            if (nextLvDef && !lot.project) {
                const probe = applyBuildUpgrade(
                    cloneCampForProbe(camp),
                    config,
                    { v: 1, op: 'build-upgrade', lotId: lot.id, buildingId: lot.building.buildingId, level: nextLvDef.level },
                    { day: clock.day },
                );
                const nextEffects = summarizeEffects(nextLvDef, resDefs);
                upgradeSection = `
                  <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}">
                    <div class="igs-camp-build-card-body">
                      <div class="igs-camp-build-top">
                        <span class="igs-camp-build-name">▲ 升级至 Lv.${nextLvDef.level} <span class="igs-camp-tag">${nextLvDef.buildDays} 天</span></span>
                        <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="build-upgrade" data-lot-id="${escapeHtml(lot.id)}" data-building-id="${escapeHtml(lot.building.buildingId)}" data-next-level="${nextLvDef.level}" ${probe.ok ? '' : 'disabled'}>开工升级</button>
                      </div>
                      <div class="igs-camp-kv-row">${renderCostPills(nextLvDef.cost, camp.resources, resDefs)}</div>
                      <div class="igs-camp-kv-row">${nextEffects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}</div>
                      ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                    </div>
                  </div>
                `;
            }

            blocks.push(`
              <div class="igs-camp-section">
                ${lot.project ? '' : lotHeader}
                <div class="igs-camp-feature-banner">
                  ${buildingArtImg(lot.building.buildingId, bDef?.category, 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row">
                      <span class="igs-camp-tag" data-tone="accent">${escapeHtml(bDef?.name || lot.building.buildingId)} Lv.${curLv}</span>
                      ${effectTags.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}
                    </div>
                  </div>
                </div>
                ${workerSection}
                ${upgradeSection}
              </div>
            `);
        }

        // 4. 空地块：列出本环可建造建筑目录（带 60×60 建筑厚涂原画缩略图）
        if (!lot.building && !lot.project) {
            const buildCards = (config.buildings || [])
                .filter((bDef) => bDef.ring == null || bDef.ring === lot.ring)
                .map((bDef) => {
                    const lv1 = bDef.levels?.[0];
                    if (!lv1) return '';
                    const probe = applyBuildStart(
                        cloneCampForProbe(camp),
                        config,
                        { v: 1, op: 'build-start', lotId: lot.id, buildingId: bDef.id },
                        { day: clock.day },
                    );
                    const effects = summarizeEffects(lv1, resDefs);
                    return `
                      <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}" data-camp-build-option="${escapeHtml(bDef.id)}">
                        ${buildingArtImg(bDef.id, bDef.category, 60, 'igs-camp-card-art')}
                        <div class="igs-camp-build-card-body">
                          <div class="igs-camp-build-top">
                            <span class="igs-camp-build-name">${escapeHtml(bDef.name)} <span class="igs-camp-tag">${lv1.buildDays === 0 ? '即时' : `${lv1.buildDays}天`}</span></span>
                            <button
                              type="button"
                              class="igs-camp-btn"
                              data-variant="primary"
                              data-size="sm"
                              data-camp-action="build-start"
                              data-lot-id="${escapeHtml(lot.id)}"
                              data-building-id="${escapeHtml(bDef.id)}"
                              data-building-name="${escapeHtml(bDef.name)}"
                              ${probe.ok ? '' : 'disabled'}
                            >建造</button>
                          </div>
                          <div class="igs-camp-kv-row">${renderCostPills(lv1.cost, camp.resources, resDefs)}</div>
                          <div class="igs-camp-kv-row">${effects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}</div>
                          ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                        </div>
                      </div>
                    `;
                }).join('');

            blocks.push(`
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-build-list">
                  ${buildCards || '<div class="igs-camp-reason">该环暂无可建建筑</div>'}
                </div>
              </div>
            `);
        }

        return blocks.join('');
    }

    function renderEdictAndRaidHtml(view) {
        const camp = view.preview.camp;
        const activeEdict = getEdictDef(camp.activeEdict);
        const pendingRaids = listPendingRaids(view.preview);

        const raidBlock = pendingRaids.length
            ? pendingRaids.map((raid) => `
              <div class="igs-camp-section" data-camp-raid-id="${escapeHtml(raid.id)}">
                <div class="igs-camp-section-head">
                  <div class="igs-camp-section-title">
                    ${uiArtImg('shield', 22, 'igs-camp-head-art')}
                    <span>袭击警报 · ${escapeHtml(raid.title)}</span>
                  </div>
                  <span class="igs-camp-tag" data-tone="bad">威胁 ${raid.effectiveStrength} vs 防御 ${formatNumber(camp.defense)}</span>
                </div>
                <div class="igs-camp-reason">${escapeHtml(raid.brief || '武装袭击迫近外围，请选择亲自迎战或依托防线迎击。')}</div>
                <div class="igs-camp-kv-row">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="raid-fight" data-raid-id="${escapeHtml(raid.id)}" data-combat-id="${escapeHtml(raid.combatId)}">亲自迎战</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="raid-auto" data-raid-id="${escapeHtml(raid.id)}">依托防线迎击</button>
                </div>
              </div>
            `).join('')
            : '';

        const edictButtons = Object.values(CAMP_EDICTS).map((ed) => {
            const active = ed.id === activeEdict.id;
            return `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="${active ? 'primary' : ''}" data-camp-action="set-edict" data-edict-id="${escapeHtml(ed.id)}" ${active ? 'aria-pressed="true"' : ''}>${escapeHtml(ed.shortLabel)}</button>`;
        }).join('');

        return `
          ${raidBlock}
          <div class="igs-camp-section" data-camp-edict-section="1" data-active-edict="${escapeHtml(activeEdict.id)}">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${uiArtImg('morale', 20, 'igs-camp-head-art')}
                <span>营地法令 · ${escapeHtml(activeEdict.name)}</span>
              </div>
              <div class="igs-camp-kv-row">${edictButtons}</div>
            </div>
            <div class="igs-camp-reason">${escapeHtml(activeEdict.description)}</div>
          </div>
        `;
    }

    function renderPendingDrawerHtml(view) {
        const items = Array.isArray(view.pendingItems) ? view.pendingItems : [];
        const rows = items.length
            ? items.map((item) => `
              <div class="igs-camp-pending-item" data-camp-pending-id="${escapeHtml(item.id)}">
                <span>${escapeHtml(formatPendingOpLabel(item.op, view.config))}</span>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="remove-draft" data-draft-id="${escapeHtml(item.id)}">撤销</button>
              </div>
            `).join('')
            : '<div class="igs-camp-kv-row"><span class="igs-camp-tag">暂无待归档草稿 · 所有建设部署已即时生效</span></div>';

        return `
          <div class="igs-camp-pending-drawer" data-camp-pending-count="${items.length}">
            <div class="igs-camp-pending-head">
              <span class="igs-camp-section-title">待归档操作（${items.length}）</span>
              <span class="igs-camp-tag">下次探索自动随回合归档</span>
            </div>
            <div class="igs-camp-pending-list">${rows}</div>
          </div>
        `;
    }

    function renderCurrentView() {
        const el = ensureMounted();
        if (!el) return;
        if (!lastView || !lastView.ok) {
            const msg = lastView?.errors?.[0]?.message || lastView?.reason || '未检测到有效的 survival_config 卡片配置。';
            el.innerHTML = `
              <div class="igs-camp-shell">
                <div class="igs-camp-header">
                  <div class="igs-camp-title-row">
                    <span class="igs-camp-hazard-bar"></span>
                    <h2 class="igs-camp-title">营地部署</h2>
                  </div>
                  <button type="button" class="igs-camp-btn" data-camp-action="close">× 关闭</button>
                </div>
                <div class="igs-camp-detail-scroll">
                  <div class="igs-camp-section">
                    <div class="igs-camp-reason">${escapeHtml(msg)}</div>
                  </div>
                </div>
                <div class="igs-camp-toast" data-camp-toast data-show="0"></div>
              </div>
            `;
            return;
        }

        const { config, preview, snapshot } = lastView;
        const camp = preview.camp;
        const clock = preview.clock;
        const slotIdx = Number.isInteger(clock.slot) ? clock.slot : (Number(clock.slotIndex) || 0);
        const slotName = TIME_SLOTS[slotIdx] || clock.slotName || '清晨';
        const remainingSlotsToday = Math.max(1, TIME_SLOTS.length - slotIdx);
        const dailyNet = estimateDailyNet(camp, config, preview.startConfig?.difficulty);
        const morale = Math.max(0, Math.min(100, Math.round(Number(camp.morale) || 0)));
        const moraleTier = morale >= 55 ? 'good' : (morale >= 30 ? 'warn' : 'bad');
        const isExploreBusy = snapshot?.status === 'busy' || snapshot?.status === 'preparing';

        const resourceChips = (config.resources || []).map((r) => {
            const val = Number(camp.resources?.[r.id]) || 0;
            const delta = Number(dailyNet[r.id]) || 0;
            const sign = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : 'zero');
            const deltaText = delta === 0 ? '±0/日' : `${delta > 0 ? '+' : ''}${formatNumber(delta)}/日`;
            return `
              <div class="igs-camp-chip" data-camp-res="${escapeHtml(r.id)}">
                ${resourceArtImg(r.icon || r.id, 18, 'igs-camp-hud-art')}
                <span class="igs-chip-label">${escapeHtml(r.name)}</span>
                <span class="igs-chip-val">${formatNumber(val)}</span>
                <span class="igs-chip-delta" data-sign="${sign}">${deltaText}</span>
              </div>
            `;
        }).join('');

        el.innerHTML = `
          <div class="igs-camp-shell" data-camp-day="${clock.day}" data-camp-slot="${clock.slotIndex}">
            <div class="igs-camp-header">
              <div class="igs-camp-title-row">
                <span class="igs-camp-hazard-bar"></span>
                <h2 class="igs-camp-title">营地部署</h2>
                <span class="igs-camp-clock-badge">第 ${clock.day} 天 · ${escapeHtml(slotName)}</span>
                <span class="igs-camp-explore-tag" data-busy="${isExploreBusy ? '1' : '0'}"><span class="igs-camp-status-dot"></span>${isExploreBusy ? '探索生成中 · 建设可用' : '纯程序即时生效'}</span>
              </div>
              <div class="igs-camp-header-actions">
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="clock-advance" data-steps="1" data-reason="营地休整">休整 +1 段</button>
                <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clock-advance" data-steps="${remainingSlotsToday}" data-reason="结束今日">结束今日 (+${remainingSlotsToday})</button>
                ${typeof onOpenReader === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-reader">阅读正文</button>' : ''}
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close">× 关闭</button>
              </div>
            </div>

            <div class="igs-camp-hud">
              <div class="igs-camp-metrics">
                <div class="igs-camp-chip" data-camp-metric="morale">
                  ${uiArtImg('morale', 18, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">士气</span>
                  <span class="igs-chip-val">${morale}</span>
                  <span class="igs-camp-morale-bar"><span class="igs-camp-morale-fill" data-tier="${moraleTier}" style="width:${morale}%"></span></span>
                </div>
                <div class="igs-camp-chip" data-camp-metric="defense">
                  ${uiArtImg('shield', 18, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">防御</span>
                  <span class="igs-chip-val">${formatNumber(camp.defense)}</span>
                </div>
                <div class="igs-camp-chip" data-camp-metric="beds">
                  ${uiArtImg('bed', 18, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">床位</span>
                  <span class="igs-chip-val">${camp.memberCount}/${camp.beds}</span>
                </div>
              </div>
              <div class="igs-camp-resources">${resourceChips}</div>
            </div>

            <div class="igs-camp-body">
              <div class="igs-camp-map-pane">
                ${renderRingMapHtml({ camp, config, selectedLotId })}
              </div>
              <div class="igs-camp-side-pane">
                <div class="igs-camp-detail-scroll">
                  ${renderEdictAndRaidHtml(lastView)}
                  ${renderLotDetailHtml(lastView)}
                </div>
                ${renderPendingDrawerHtml(lastView)}
              </div>
            </div>

            <div class="igs-camp-toast" data-camp-toast data-show="0"></div>
          </div>
        `;
    }

    function updateLauncherBadge() {
        if (!launcher) return;
        const badge = launcher.querySelector('[data-camp-launcher-badge]');
        if (!badge) return;
        const count = lastView?.pendingItems?.length || 0;
        if (count > 0) {
            badge.textContent = `${count}`;
            badge.style.display = '';
        } else {
            badge.textContent = '';
            badge.style.display = 'none';
        }
    }

    function mountLauncher(container = null) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const d = doc();
        if (!d) return { ok: false, reason: 'no-document' };
        ensureStyle(d);
        const host = container || d.body;
        if (!host) return { ok: false, reason: 'no-mount-target' };
        if (launcher && launcher.parentNode) launcher.parentNode.removeChild(launcher);
        launcher = d.createElement('button');
        launcher.type = 'button';
        launcher.id = CAMP_LAUNCHER_ID;
        launcher.setAttribute('data-survival-camp-launcher', '1');
        launcher.innerHTML = `${uiArtImg('camp', 18, 'igs-camp-hud-art')}<span>营地部署</span><span class="igs-camp-launcher-badge" data-camp-launcher-badge style="display:none"></span>`;
        launcher.addEventListener('click', () => { void toggle(); });
        host.appendChild(launcher);
        updateLauncherBadge();
        return { ok: true, element: launcher };
    }

    async function refresh(refreshOptions = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const seq = ++refreshSeq;
        if (typeof replayCampWithDrafts !== 'function') {
            lastView = { ok: false, reason: 'replay-provider-missing' };
            if (isOpen) renderCurrentView();
            updateLauncherBadge();
            return lastView;
        }
        const mergedOpts = { ...stickyReplayOptions, ...(refreshOptions && typeof refreshOptions === 'object' ? refreshOptions : {}) };
        const view = await replayCampWithDrafts(mergedOpts);
        if (destroyed || seq !== refreshSeq) return view;
        lastView = view;
        if (isOpen) renderCurrentView();
        updateLauncherBadge();
        return view;
    }

    async function open(openOptions = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        if (openOptions.lotId) selectedLotId = String(openOptions.lotId);
        if (openOptions && typeof openOptions === 'object') {
            stickyReplayOptions = {};
            if (openOptions.config) stickyReplayOptions.config = openOptions.config;
            if (openOptions.cardOverride) stickyReplayOptions.cardOverride = openOptions.cardOverride;
            if (openOptions.handlers) stickyReplayOptions.handlers = openOptions.handlers;
        }
        isOpen = true;
        el.setAttribute('data-open', '1');
        return refresh(openOptions);
    }

    function close() {
        isOpen = false;
        if (root) root.setAttribute('data-open', '0');
        return { ok: true };
    }

    async function toggle(openOptions = {}) {
        return isOpen ? close() : open(openOptions);
    }

    function getState() {
        return {
            open: isOpen,
            selectedLotId,
            pendingCount: lastView?.pendingItems?.length || 0,
            day: lastView?.preview?.clock?.day ?? null,
            slotIndex: lastView?.preview?.clock?.slotIndex ?? null,
            morale: lastView?.preview?.camp?.morale ?? null,
        };
    }

    if (logicalSource && typeof logicalSource.subscribe === 'function') {
        offSource = logicalSource.subscribe(() => {
            if (isOpen && !destroyed) void refresh();
        });
    }
    if (draftsStore && typeof draftsStore.subscribe === 'function') {
        offDrafts = draftsStore.subscribe(() => {
            if (isOpen && !destroyed) void refresh();
        });
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (toastTimer != null) clearTimeout(toastTimer);
        if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } }
        if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
        if (root) {
            root.removeEventListener('click', handleClick);
            root.remove();
            root = null;
        }
        if (launcher) {
            launcher.remove();
            launcher = null;
        }
    }

    return {
        open,
        close,
        toggle,
        refresh,
        mountLauncher,
        getState,
        destroy,
    };
}
