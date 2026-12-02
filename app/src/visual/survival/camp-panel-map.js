// 营地 2.5D 等距建筑视图渲染器：
// - 采用 16:9 2.5D 等距废土据点原画底图（iso-terrain.webp）+ 透明 3D 等距建筑模型（含 Lv.1 / Lv.2 升级外观与施工脚手架）；
// - 正常运行建筑自带零 SVG 纯 CSS 动画（炉火火星与袅袅青烟、水井波光、温室补光孢子、工坊电焊火星、哨塔扫描探照灯等）；
// - 已派驻角色的实时缝合立绘头像直接悬挂在建筑物正上方，点击即可打招呼或发起深入互动；
// - 未派驻角色与暂居幸存者在等距土路上自由闲逛，靠近彼此自动冒泡互动（全程零 SVG）。

import { getBuildingDefsMap } from '../../survival/camp-engine.js';
import {
    getConstructionIsoUrl,
    getIsoTerrainUrl,
    getLockedPadIsoUrl,
    isoBuildingArtImg,
    resolveBuildingKind,
    uiArtImg,
} from './camp-panel-icons.js';

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 精确对齐 iso-terrain.webp 16:9 等距地基垫块的坐标表
const ISO_PAD_COORDS_BY_ID = Object.freeze({
    'lot-core': { xPct: 50.0, yPct: 45.5 },
    'lot-1d': { xPct: 50.0, yPct: 24.5 },
    'lot-1a': { xPct: 74.0, yPct: 45.5 },
    'lot-1b': { xPct: 50.0, yPct: 68.0 },
    'lot-1c': { xPct: 26.0, yPct: 45.5 },
    'lot-2b': { xPct: 29.5, yPct: 27.0 },
    'lot-2a': { xPct: 81.0, yPct: 76.0 },
});

// 保留原有 computeRingLayout 导出以兼容单测与自定义环图需求
export function computeRingLayout(lots) {
    const list = Object.values(lots || {});
    const maxRing = list.reduce((acc, l) => Math.max(acc, Number(l?.ring) || 0), 0);
    const radiusByRing = new Map([[0, 0]]);
    if (maxRing === 1) {
        radiusByRing.set(1, 27);
    } else if (maxRing === 2) {
        radiusByRing.set(1, 25);
        radiusByRing.set(2, 41);
    } else if (maxRing >= 3) {
        for (let r = 1; r <= maxRing; r += 1) {
            radiusByRing.set(r, 17 + ((r - 1) / (maxRing - 1)) * 25);
        }
    }

    const byRing = new Map();
    for (const lot of list) {
        const r = Number(lot?.ring) || 0;
        if (!byRing.has(r)) byRing.set(r, []);
        byRing.get(r).push(lot);
    }

    const placed = [];
    for (const [ring, group] of byRing.entries()) {
        group.sort((a, b) => {
            const aa = Number.isFinite(a.angle) ? a.angle : 9999;
            const ba = Number.isFinite(b.angle) ? b.angle : 9999;
            return aa - ba || String(a.id).localeCompare(String(b.id));
        });
        const radiusPct = radiusByRing.get(ring) ?? 39;
        for (let i = 0; i < group.length; i += 1) {
            const lot = group[i];
            if (ring === 0) {
                placed.push({ lot, xPct: 50, yPct: 50, angleDeg: 0, radiusPct: 0 });
                continue;
            }
            const angleDeg = Number.isFinite(lot.angle) ? lot.angle : i * (360 / group.length);
            const rad = (angleDeg * Math.PI) / 180;
            const xPct = 50 + Math.cos(rad) * radiusPct;
            const yPct = 50 + Math.sin(rad) * radiusPct;
            placed.push({ lot, xPct, yPct, angleDeg, radiusPct });
        }
    }
    return { maxRing, radiusByRing, placed };
}

// 2.5D 等距地基投影布局：优先命中实景垫块坐标，其他自定义地块自动按等距椭圆排布并按 Y 深度排序
export function computeIsoLayout(lots) {
    const ringLayout = computeRingLayout(lots);
    const placed = ringLayout.placed.map((item) => {
        const preset = ISO_PAD_COORDS_BY_ID[item.lot.id];
        let xPct;
        let yPct;
        if (preset) {
            xPct = preset.xPct;
            yPct = preset.yPct;
        } else if (item.lot.ring === 0) {
            xPct = 50;
            yPct = 45.5;
        } else {
            const rad = (item.angleDeg * Math.PI) / 180;
            const rx = item.lot.ring === 1 ? 24 : 35;
            const ry = item.lot.ring === 1 ? 21 : 30;
            xPct = Math.max(12, Math.min(88, 50 + Math.cos(rad) * rx));
            yPct = Math.max(18, Math.min(82, 46.5 + Math.sin(rad) * ry));
        }
        return {
            ...item,
            xPct,
            yPct,
            zIndex: Math.round(10 + yPct),
        };
    });
    placed.sort((a, b) => a.yPct - b.yPct || a.xPct - b.xPct);
    return { maxRing: ringLayout.maxRing, placed };
}

function renderBuildingFxHtml(kind, { running = false, building = false, level = 1 } = {}) {
    if (building) {
        return `
          <span class="igs-iso-fx igs-iso-fx-build" aria-hidden="true">
            <span class="igs-fx-dust d1"></span>
            <span class="igs-fx-dust d2"></span>
            <span class="igs-fx-spark s1"></span>
          </span>
        `;
    }
    if (!running) return '';
    switch (kind) {
        case 'hearth':
            return `
              <span class="igs-iso-fx igs-iso-fx-hearth" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-fire-glow"></span>
                <span class="igs-fx-ember e1"></span>
                <span class="igs-fx-ember e2"></span>
                <span class="igs-fx-ember e3"></span>
                <span class="igs-fx-smoke sm1"></span>
                <span class="igs-fx-smoke sm2"></span>
              </span>
            `;
        case 'well':
            return `
              <span class="igs-iso-fx igs-iso-fx-well" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-water-shimmer"></span>
                <span class="igs-fx-drop d1"></span>
                <span class="igs-fx-drop d2"></span>
              </span>
            `;
        case 'garden':
            return `
              <span class="igs-iso-fx igs-iso-fx-garden" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-sun-aura"></span>
                <span class="igs-fx-leaf l1"></span>
                <span class="igs-fx-leaf l2"></span>
                <span class="igs-fx-leaf l3"></span>
              </span>
            `;
        case 'salvage':
        case 'workshop':
            return `
              <span class="igs-iso-fx igs-iso-fx-forge" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-forge-glow"></span>
                <span class="igs-fx-spark s1"></span>
                <span class="igs-fx-spark s2"></span>
                <span class="igs-fx-smoke sm1"></span>
              </span>
            `;
        case 'watchtower':
            return `
              <span class="igs-iso-fx igs-iso-fx-tower" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-searchlight"></span>
                <span class="igs-fx-beacon"></span>
              </span>
            `;
        case 'medical':
            return `
              <span class="igs-iso-fx igs-iso-fx-medical" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-med-pulse"></span>
              </span>
            `;
        case 'tent':
            return `
              <span class="igs-iso-fx igs-iso-fx-tent" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-lantern-glow"></span>
              </span>
            `;
        case 'wall':
            return `
              <span class="igs-iso-fx igs-iso-fx-wall" data-lv="${level}" aria-hidden="true">
                <span class="igs-fx-beacon"></span>
              </span>
            `;
        default:
            return '';
    }
}

function renderAvatarVisual(surv, portraitUrls) {
    const url = portraitUrls && typeof portraitUrls.get === 'function' ? portraitUrls.get(surv.id) : '';
    const initial = escapeHtml(String(surv?.name || surv?.id || '?').slice(0, 1));
    if (url) {
        return `<img class="igs-iso-avatar-img" src="${escapeHtml(url)}" alt="${escapeHtml(surv.name || surv.id)}" decoding="async" draggable="false">`;
    }
    return `<span class="igs-iso-avatar-fallback">${initial}</span>`;
}

function renderHangingWorkersHtml({ workerIds = [], survivors = null, portraitUrls = null, locationLabel = '', isBuild = false }) {
    if (!workerIds.length) return '';
    const byId = survivors?.byId || {};
    const pins = workerIds.map((wId) => {
        const surv = byId[wId] || { id: wId, name: wId === 'lead' ? '营长' : wId, roleTitle: '成员' };
        const name = surv.name || wId;
        const dutyText = isBuild ? '施工' : '值守';
        return `
          <button
            type="button"
            class="igs-iso-worker-pin"
            data-camp-action="interact-survivor"
            data-survivor-id="${escapeHtml(wId)}"
            data-location-label="${escapeHtml(locationLabel)}"
            data-is-build="${isBuild ? '1' : '0'}"
            title="${escapeHtml(`${name} · ${dutyText}`)}"
          >
            <span class="igs-iso-pin-medallion">
              ${renderAvatarVisual(surv, portraitUrls)}
              <span class="igs-iso-pin-dot" data-build="${isBuild ? '1' : '0'}"></span>
            </span>
            <span class="igs-iso-pin-name">${escapeHtml(name)}</span>
          </button>
        `;
    }).join('');
    return `<div class="igs-iso-worker-rail" data-worker-count="${workerIds.length}">${pins}</div>`;
}

export function renderRingMapHtml({
    camp,
    config,
    selectedLotId = null,
    survivors = null,
    portraitUrls = null,
    clock = null,
    roamers = [],
    activeExpeditions = [],
    ledExpeditionUiState = {},
    delegatedProgressMap = new Map(),
    specialEvents = [],
    activeHandlingEvent = null,
    getActorPosition = null,
    isLeadAway = false,
    quest = null,
    directorStatus = null,
} = {}) {
    const bDefs = getBuildingDefsMap(config);
    const layout = computeIsoLayout(camp?.lots || {});
    const unlockedRing = Number.isInteger(camp?.unlockedRing) ? camp.unlockedRing : 1;
    const terrainUrl = getIsoTerrainUrl();
    const slotIdx = Number.isInteger(clock?.slot) ? clock.slot : (Number(clock?.slotIndex) || 0);
    const timePhase = slotIdx === 0 ? 'morning' : (slotIdx === 1 ? 'noon' : (slotIdx === 2 ? 'dusk' : 'night'));

    const outerLockedOverlay = '';

    const outOnExpIds = new Set();
    for (const exp of Array.isArray(activeExpeditions) ? activeExpeditions : []) {
        if (exp && exp.status === 'active') {
            for (const id of exp.squad || []) outOnExpIds.add(id);
        }
    }
    // 正在地图上执行漫游/事件处置/交谈/集结的角色暂时不重复挂在建筑屋顶，彻底消除「分身双人」Bug
    const activeRoamerIds = new Set(
        (Array.isArray(roamers) ? roamers : []).map((r) => r?.id).filter(Boolean),
    );

    const nodes = layout.placed.map(({ lot, xPct, yPct, zIndex }) => {
        const isSelected = lot.id === selectedLotId;
        const isLocked = !lot.unlocked;
        const proj = lot.project && lot.project.status === 'building' ? lot.project : null;
        const bDef = lot.building ? bDefs.get(lot.building.buildingId) : null;
        const pDef = proj ? bDefs.get(proj.buildingId) : null;
        const isEmpty = !lot.building && !proj;
        const curLevel = lot.building?.level || 1;
        const kind = lot.building
            ? resolveBuildingKind(lot.building.buildingId, bDef?.category)
            : (proj ? resolveBuildingKind(proj.buildingId, pDef?.category) : 'empty');

        let modelHtml = '';
        let cornerBadge = '';
        let nameText = lot.label || lot.id;
        let metaText = '';
        let progressHtml = '';
        let isRunning = false;
        let fxHtml = '';
        let assignedIds = [];

        if (isLocked) {
            modelHtml = `<img class="igs-camp-art-img igs-iso-model-img igs-iso-locked-img" src="${escapeHtml(getLockedPadIsoUrl())}" width="112" height="112" alt="未解锁外环" decoding="async" draggable="false">`;
            metaText = `R${lot.ring} 封锁`;
        } else if (proj) {
            const pct = proj.buildDays > 0 ? Math.min(100, Math.round((proj.progress / proj.buildDays) * 100)) : 100;
            assignedIds = (Array.isArray(proj.workers) ? proj.workers : []).filter((id) => !outOnExpIds.has(id));
            const workers = assignedIds.length;
            if (proj.kind === 'upgrade' && lot.building) {
                modelHtml = isoBuildingArtImg(lot.building.buildingId, curLevel, bDef?.category, 120, 'igs-iso-model-img igs-iso-model-upgrading', pDef?.name || proj.buildingId);
            } else {
                modelHtml = `<img class="igs-camp-art-img igs-iso-model-img igs-iso-model-building" src="${escapeHtml(getConstructionIsoUrl())}" width="118" height="118" alt="施工中" decoding="async" draggable="false">`;
            }
            cornerBadge = `<span class="igs-lot-badge-icon">${uiArtImg('hammer', 15)}</span>`;
            nameText = `${pDef?.name || proj.buildingId}${proj.kind === 'upgrade' ? ` ↑Lv.${proj.targetLevel}` : ''}`;
            metaText = `${proj.kind === 'upgrade' ? '升级中' : '施工中'} ${proj.progress}/${proj.buildDays}天 · ${workers}人`;
            progressHtml = `<div class="igs-lot-progress"><div class="igs-lot-progress-bar" style="width:${pct}%"></div></div>`;
            fxHtml = renderBuildingFxHtml(kind, { building: true, level: proj.targetLevel || 1 });
        } else if (lot.building) {
            const lvDef = bDef?.levels?.[curLevel - 1];
            const slots = Number(lvDef?.workerSlots) || 0;
            assignedIds = (Array.isArray(lot.workers) ? lot.workers : []).filter((id) => !outOnExpIds.has(id));
            const workers = assignedIds.length;
            isRunning = slots === 0 || workers > 0;
            const spriteSize = lot.ring === 0 ? 136 : (curLevel >= 2 ? 128 : 118);
            modelHtml = isoBuildingArtImg(
                lot.building.buildingId,
                curLevel,
                bDef?.category || 'facility',
                spriteSize,
                `igs-iso-model-img ${isRunning ? 'igs-iso-running' : 'igs-iso-idle'}`,
                bDef?.name || lot.building.buildingId,
            );
            cornerBadge = `<span class="igs-lot-lv-badge" data-lv="${curLevel}">Lv.${curLevel}</span>`;
            nameText = bDef?.name || lot.building.buildingId;
            metaText = slots > 0
                ? (workers > 0 ? `${workers}/${slots}人` : `空岗 0/${slots}`)
                : (lot.ring === 0 ? '核心' : '运转中');
            fxHtml = renderBuildingFxHtml(kind, { running: isRunning, level: curLevel });
        } else {
            modelHtml = `<span class="igs-iso-empty-pad" aria-hidden="true"><span class="igs-iso-empty-plus">+</span></span>`;
            metaText = `空地 · R${lot.ring}`;
        }

        const hangingWorkersHtml = renderHangingWorkersHtml({
            workerIds: assignedIds.filter((id) => !activeRoamerIds.has(id)),
            survivors,
            portraitUrls,
            locationLabel: `${nameText}（${lot.label || lot.id}）`,
            isBuild: Boolean(proj),
        });

        const nodeZ = isSelected ? 90 : zIndex;
        return `
          <div
            class="igs-iso-lot-anchor"
            data-lot-anchor="${escapeHtml(lot.id)}"
            data-selected="${isSelected ? '1' : '0'}"
            style="left:${xPct.toFixed(2)}%;top:${yPct.toFixed(2)}%;z-index:${nodeZ};"
          >
            ${hangingWorkersHtml}
            <button
              type="button"
              class="igs-camp-lot-node"
              data-camp-select-lot="${escapeHtml(lot.id)}"
              data-ring="${lot.ring}"
              data-selected="${isSelected ? '1' : '0'}"
              data-locked="${isLocked ? '1' : '0'}"
              data-empty="${isEmpty ? '1' : '0'}"
              data-building-project="${proj ? '1' : '0'}"
              data-running="${isRunning ? '1' : '0'}"
              data-building-kind="${escapeHtml(kind)}"
              data-level="${lot.building ? curLevel : 0}"
              title="${escapeHtml(`${nameText} · ${lot.label || lot.id}（${metaText}）`)}"
            >
              <span class="igs-iso-model-stage">
                <span class="igs-iso-ground-shadow" aria-hidden="true"></span>
                ${modelHtml}
                ${fxHtml}
                ${cornerBadge}
              </span>
              <span class="igs-iso-plate">
                <span class="igs-lot-name">${escapeHtml(nameText)}</span>
                <span class="igs-lot-meta">${escapeHtml(metaText)}</span>
                ${progressHtml}
              </span>
            </button>
          </div>
        `;
    }).join('');

    const roamerNodes = (Array.isArray(roamers) ? roamers : []).map((r) => {
        const surv = survivors?.byId?.[r.id] || r;
        const isLead = r.id === 'lead';
        const showBubble = Boolean(r.bubble && r.bubbleTicks > 0);
        const phase = r.phase || 'normal';
        return `
          <button
            type="button"
            class="igs-iso-roamer"
            data-camp-roamer-id="${escapeHtml(r.id)}"
            data-camp-action="interact-survivor"
            data-survivor-id="${escapeHtml(r.id)}"
            data-location-label="营地空地漫步中"
            data-is-lead="${isLead ? '1' : '0'}"
            data-state="${escapeHtml(r.state || 'idle')}"
            data-phase="${escapeHtml(phase)}"
            data-facing="${escapeHtml(r.facing || 'right')}"
            style="left:${Number(r.x || 50).toFixed(2)}%;top:${Number(r.y || 55).toFixed(2)}%;z-index:${Math.round(20 + Number(r.y || 55))};"
            title="${escapeHtml(`${surv.name || r.id}`)}"
          >
            <span class="igs-iso-bubble" data-roamer-bubble data-show="${showBubble ? '1' : '0'}">${escapeHtml(r.bubble || '')}</span>
            <span class="igs-iso-roamer-body">
              <span class="igs-iso-roamer-avatar">${renderAvatarVisual(surv, portraitUrls)}</span>
              <span class="igs-iso-roamer-shadow" aria-hidden="true"></span>
            </span>
            <span class="igs-iso-roamer-name">${escapeHtml(surv.name || r.id)}</span>
          </button>
        `;
    }).join('');

    const lotCoordLookup = new Map(layout.placed.map((p) => [p.lot.id, { x: p.xPct, y: p.yPct }]));
    const visibleEvents = Array.isArray(specialEvents) ? [...specialEvents] : [];
    if (activeHandlingEvent && !visibleEvents.some((e) => e && e.id === activeHandlingEvent.id)) {
        visibleEvents.push({ ...activeHandlingEvent, _handling: true });
    }
    const eventBubblesHtml = visibleEvents.map((ev) => {
        const isHandling = Boolean(ev._handling || (activeHandlingEvent && ev.id === activeHandlingEvent.id));
        let ex = Number(ev.xPct) || 50;
        let ey = Number(ev.yPct) || 45;
        if (!isHandling && ev.anchorType === 'npc' && ev.npcId && typeof getActorPosition === 'function') {
            const pos = getActorPosition(ev.npcId);
            if (pos) {
                ex = pos.x;
                ey = Math.max(12, pos.y - 10);
            }
        } else if (!isHandling && ev.anchorType === 'lot' && ev.anchorId && lotCoordLookup.has(ev.anchorId)) {
            const lc = lotCoordLookup.get(ev.anchorId);
            ex = lc.x;
            ey = Math.max(12, lc.y - 11);
        }
        const isAiEv = Boolean(ev.aiGenerated);
        const icon = isHandling ? '▶' : (isAiEv ? '✦' : (ev.kind === 'urgent' ? '!' : '◆'));
        const label = isHandling
            ? `处理中 · ${ev.badgeLabel || ev.title}`
            : (ev.badgeLabel || ev.title);
        return `
          <button
            type="button"
            class="igs-iso-event-bubble"
            data-camp-action="${isHandling ? '' : 'open-special-event'}"
            data-event-id="${escapeHtml(ev.id)}"
            data-event-kind="${escapeHtml(ev.kind || 'anomaly')}"
            data-ai-event="${isAiEv ? '1' : '0'}"
            data-handling="${isHandling ? '1' : '0'}"
            data-lead-away="${isLeadAway ? '1' : '0'}"
            style="left:${ex.toFixed(2)}%;top:${ey.toFixed(2)}%;${!isHandling && isLeadAway ? 'opacity:0.65;' : ''}"
            ${isHandling ? 'disabled' : ''}
            title="${escapeHtml(isHandling ? `正在现场处理：${ev.title || ev.badgeLabel}` : (isLeadAway ? `${ev.title || ev.badgeLabel}（外出中）` : (ev.title || ev.badgeLabel)))}"
          >
            <span class="igs-iso-event-dot" aria-hidden="true">${icon}</span>
            <span>${escapeHtml(label)}</span>
          </button>
        `;
    }).join('');

    const expHudCards = (Array.isArray(activeExpeditions) ? activeExpeditions : []).map((exp) => {
        const byId = survivors?.byId || {};
        const names = (exp.squad || []).map((id) => byId[id]?.name || (id === 'lead' ? '主角' : id)).join('、');
        if (exp.mode === 'led') {
            const uiSt = ledExpeditionUiState?.[exp.expId] || {};
            const needsCmd = Boolean(uiSt.needsCommand);
            const isRallying = Boolean(uiSt.rallying);
            const combatBtn = exp.pendingEncounter
                ? `
                  <button
                    type="button"
                    class="igs-iso-exp-cmd-btn"
                    data-camp-action="exp-combat"
                    data-exp-id="${escapeHtml(exp.expId)}"
                    style="border-color:rgba(223,106,84,0.92);background:linear-gradient(135deg,rgba(148,34,24,0.96),rgba(78,20,16,0.96));color:#ffe2da;"
                  >
                    <span class="igs-iso-exp-pulse" style="background:#ff7661;" aria-hidden="true"></span>
                    <span>⚔ 遇敌开战 · ${escapeHtml(exp.pendingEncounter.enemyName || exp.destName)}</span>
                  </button>
                `
                : '';
            if (needsCmd) {
                return `
                  <button
                    type="button"
                    class="igs-iso-exp-cmd-btn"
                    data-camp-action="command-expedition"
                    data-exp-id="${escapeHtml(exp.expId)}"
                  >
                    <span class="igs-iso-exp-pulse" aria-hidden="true"></span>
                    <span>小队需要指挥 · ${escapeHtml(exp.destName)}</span>
                  </button>
                  ${combatBtn}
                `;
            }
            return `
              <div class="igs-iso-exp-pill" data-exp-mode="led" data-exp-id="${escapeHtml(exp.expId)}">
                <span class="igs-iso-exp-dot" aria-hidden="true"></span>
                <span>${isRallying ? '集结出发' : '探险中'} · ${escapeHtml(exp.destName)}</span>
              </div>
              ${combatBtn}
            `;
        }
        const prog = delegatedProgressMap instanceof Map ? delegatedProgressMap.get(exp.expId) : null;
        const pct = Math.max(0, Math.min(100, Math.round(Number(prog?.pct) || 0)));
        return `
          <div class="igs-iso-exp-pill" data-exp-mode="delegated" data-exp-id="${escapeHtml(exp.expId)}">
            <span class="igs-iso-exp-dot" data-delegated="1" aria-hidden="true"></span>
            <span>探险中 · ${escapeHtml(names)} → ${escapeHtml(exp.destName)}</span>
            ${prog ? `<span class="igs-iso-exp-mini-bar"><span style="width:${pct}%"></span></span>` : ''}
          </div>
        `;
    }).join('');

    const runningCount = layout.placed.filter(({ lot }) => {
        if (!lot.building) return false;
        const bDef = bDefs.get(lot.building.buildingId);
        const slots = Number(bDef?.levels?.[(lot.building.level || 1) - 1]?.workerSlots) || 0;
        return slots === 0 || (lot.workers?.length || 0) > 0;
    }).length;

    const questPillHtml = quest && quest.title
        ? `
          <div class="igs-camp-quest-strip">
            <span class="igs-camp-tag" data-tone="accent">${escapeHtml(quest.tag || '目标')}</span>
            <span>${escapeHtml(quest.title)}</span>
          </div>
        `
        : '';

    const directorPillHtml = directorStatus
        ? (() => {
            const on = Boolean(directorStatus.enabled);
            const txt = !on
                ? '事件导演 · 关'
                : (directorStatus.inFlight
                    ? '✦ 推演中…'
                    : `✦ 预演就绪 ${Number(directorStatus.readyCount) || 0}`);
            const tip = !on
                ? '点击开启后台静默事件预演'
                : (directorStatus.inFlight
                    ? '正结合近期记忆静默预生成后续事件'
                    : (directorStatus.titles?.length
                        ? `已静默备好：${directorStatus.titles.join(' / ')}（点击切换开关）`
                        : '每隔数日静默预生成贴合剧情的营地事件（点击切换开关）'));
            return `
              <span class="igs-legend-sep" aria-hidden="true"></span>
              <button type="button" class="igs-camp-cam-pill igs-camp-director-pill" data-camp-action="toggle-event-director" data-active="${on ? '1' : '0'}" data-inflight="${directorStatus.inFlight ? '1' : '0'}" title="${escapeHtml(tip)}">${escapeHtml(txt)}</button>
            `;
        })()
        : '';

    return `
      <div class="igs-camp-map-backdrop" style="background-image:url('${escapeHtml(terrainUrl)}')" aria-hidden="true"></div>
      <div class="igs-camp-map-hud-top">
        <div class="igs-camp-map-legend">
          <span class="igs-legend-item"><strong>R0–R${unlockedRing}</strong> 辐射环</span>
          <span class="igs-legend-sep" aria-hidden="true"></span>
          <span class="igs-legend-item">运转 <strong>${runningCount}</strong></span>
          <span class="igs-legend-sep" aria-hidden="true"></span>
          <span class="igs-legend-item">围墙 <strong>Lv.${camp?.wallLevel || 0}</strong></span>
          <span class="igs-legend-sep" aria-hidden="true"></span>
          <button type="button" class="igs-camp-cam-pill" data-camp-action="toggle-cam-3d" data-active="1" title="切换 3D 交互透视视角">3D 纵深 · 开</button>
          ${directorPillHtml}
        </div>
        ${questPillHtml}
      </div>
      ${expHudCards ? `<div class="igs-iso-exp-hud" data-camp-exp-hud="1">${expHudCards}</div>` : ''}
      <div class="igs-camp-ring-stage igs-camp-iso-stage" data-camp-ring-stage data-time-phase="${timePhase}">
        <img class="igs-camp-terrain-bg" src="${escapeHtml(terrainUrl)}" alt="" decoding="sync" draggable="false">
        <div class="igs-iso-atmosphere" aria-hidden="true"></div>
        ${outerLockedOverlay}
        <div class="igs-iso-buildings-layer">${nodes}</div>
        <div class="igs-iso-roaming-layer" data-camp-roaming-layer>${roamerNodes}</div>
        ${eventBubblesHtml ? `<div class="igs-iso-events-layer" data-camp-events-layer>${eventBubblesHtml}</div>` : ''}
      </div>
    `;
}
