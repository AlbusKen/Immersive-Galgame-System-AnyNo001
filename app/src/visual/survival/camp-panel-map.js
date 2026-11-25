// 营地环形地块视图渲染器：采用俯视同心环废土基地原画底图 + 高清建筑厚涂缩略图节点（零 SVG 简笔画）。

import { getBuildingDefsMap } from '../../survival/camp-engine.js';
import { buildingArtImg, getTerrainMapUrl, tileArtImg, uiArtImg } from './camp-panel-icons.js';

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 计算每个环的归一化半径（百分比，精准对应 terrain-map.webp：R0 中心 0%、R1 内环灯道 25%、R2 铁丝网外环 41%）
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
            // 屏幕极坐标：0° 正东（右）、90° 正南（下）、180° 正西（左）、270° 正北（上）
            const angleDeg = Number.isFinite(lot.angle)
                ? lot.angle
                : i * (360 / group.length);
            const rad = (angleDeg * Math.PI) / 180;
            const xPct = 50 + Math.cos(rad) * radiusPct;
            const yPct = 50 + Math.sin(rad) * radiusPct;
            placed.push({ lot, xPct, yPct, angleDeg, radiusPct });
        }
    }

    return { maxRing, radiusByRing, placed };
}

export function renderRingMapHtml({ camp, config, selectedLotId = null } = {}) {
    const bDefs = getBuildingDefsMap(config);
    const layout = computeRingLayout(camp?.lots || {});
    const unlockedRing = Number.isInteger(camp?.unlockedRing) ? camp.unlockedRing : 1;
    const terrainUrl = getTerrainMapUrl();

    // 若存在未解锁外环，仅用一层极淡的 CSS 环形封锁暗罩提示边界（非 SVG）
    const outerLockedOverlay = layout.maxRing > unlockedRing
        ? '<div class="igs-camp-ring-lock-band" aria-hidden="true"><span class="igs-camp-ring-lock-tag">外环 R2 · 未解锁</span></div>'
        : '';

    const nodes = layout.placed.map(({ lot, xPct, yPct }) => {
        const isSelected = lot.id === selectedLotId;
        const isLocked = !lot.unlocked;
        const proj = lot.project && lot.project.status === 'building' ? lot.project : null;
        const bDef = lot.building ? bDefs.get(lot.building.buildingId) : null;
        const pDef = proj ? bDefs.get(proj.buildingId) : null;
        const isEmpty = !lot.building && !proj;
        const thumbSize = lot.ring === 0 ? 52 : 44;

        let artHtml;
        let cornerBadge = '';
        let nameText;
        let metaText;
        let progressHtml = '';

        if (isLocked) {
            artHtml = tileArtImg('locked', thumbSize, 'igs-lot-thumb-img');
            nameText = lot.label || lot.id;
            metaText = `R${lot.ring} 封锁`;
        } else if (proj) {
            artHtml = buildingArtImg(proj.buildingId, pDef?.category || 'facility', thumbSize, 'igs-lot-thumb-img');
            cornerBadge = `<span class="igs-lot-badge-icon">${uiArtImg('hammer', 16)}</span>`;
            nameText = pDef?.name || proj.buildingId;
            const workers = Array.isArray(proj.workers) ? proj.workers.length : 0;
            const pct = proj.buildDays > 0 ? Math.min(100, Math.round((proj.progress / proj.buildDays) * 100)) : 100;
            metaText = `${proj.kind === 'upgrade' ? '升' : '建'} ${proj.progress}/${proj.buildDays}天 · ${workers}人`;
            progressHtml = `<div class="igs-lot-progress"><div class="igs-lot-progress-bar" style="width:${pct}%"></div></div>`;
        } else if (lot.building) {
            artHtml = buildingArtImg(lot.building.buildingId, bDef?.category || 'facility', thumbSize, 'igs-lot-thumb-img');
            cornerBadge = `<span class="igs-lot-lv-badge">Lv.${lot.building.level}</span>`;
            nameText = bDef?.name || lot.building.buildingId;
            const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
            const slots = Number(lvDef?.workerSlots) || 0;
            const workers = Array.isArray(lot.workers) ? lot.workers.length : 0;
            metaText = slots > 0 ? `${workers}/${slots}人值守` : (lot.ring === 0 ? '营地核心' : '运行中');
        } else {
            artHtml = tileArtImg('empty', thumbSize, 'igs-lot-thumb-img');
            nameText = lot.label || lot.id;
            metaText = `空地 · R${lot.ring}`;
        }

        return `
          <button
            type="button"
            class="igs-camp-lot-node"
            data-camp-select-lot="${escapeHtml(lot.id)}"
            data-ring="${lot.ring}"
            data-selected="${isSelected ? '1' : '0'}"
            data-locked="${isLocked ? '1' : '0'}"
            data-empty="${isEmpty ? '1' : '0'}"
            data-building-project="${proj ? '1' : '0'}"
            style="left:${xPct.toFixed(2)}%;top:${yPct.toFixed(2)}%;"
            title="${escapeHtml(`${lot.label || lot.id}（${metaText}）`)}"
          >
            <span class="igs-lot-art-frame">
              ${artHtml}
              ${cornerBadge}
            </span>
            <span class="igs-lot-name">${escapeHtml(nameText)}</span>
            <span class="igs-lot-meta">${escapeHtml(metaText)}</span>
            ${progressHtml}
          </button>
        `;
    }).join('');

    return `
      <div class="igs-camp-map-legend">
        <span>已解锁 R0–R${unlockedRing}</span>
        <span>围墙 Lv.${camp?.wallLevel || 0}</span>
      </div>
      <div class="igs-camp-ring-stage" data-camp-ring-stage>
        <img class="igs-camp-terrain-bg" src="${escapeHtml(terrainUrl)}" alt="" decoding="async" draggable="false">
        ${outerLockedOverlay}
        ${nodes}
      </div>
    `;
}
