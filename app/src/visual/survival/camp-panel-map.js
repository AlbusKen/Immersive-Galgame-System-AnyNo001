// 营地双态融合视图渲染器（方案 1 表现主义油画刮刀等距 × 方案 3 营长指挥桌手绘牛皮纸布防图）：
// - 默认「油画实景」态：油画建筑、悬浮铭牌与可点击地基，进入建造抽屉时点亮空地。
// - 一键切换「布防图纸」态：营长木桌煤油灯＋泛黄手绘地形等高线图 + 正片叠底（multiply）炭笔建筑草图，墨线直接吃进纸纹褶皱与灯火暖光中；
// - 全程零 SVG，完整保留幸存者漫步互动、派驻值守、突发事件气泡与昼夜氛围。

import { getBuildingDefsMap, isManufacturingBuilding, resolveBuildingWorkerSlots } from '../../survival/camp-engine.js';
import { getLotsForZone } from '../../survival/zone-map-engine.js';
import { getCropDef, getLivestockDef } from '../../survival/homestead-engine.js';
import { getThreatActionLabels, getCounterPrepDef } from '../../survival/threat-intel-engine.js';
import {
    getConstructionIsoUrl,
    getDeskMapBgUrl,
    getDeskSketchUrl,
    getHomesteadArtUrl,
    getIsoTerrainUrl,
    getLockedPadIsoUrl,
    getZoneTerrainUrl,
    isoBuildingArtImg,
    resolveBuildingKind,
} from './camp-panel-icons.js';
import { getKitbashShellFallbackUrl } from './camp-kitbash-renderer.js';

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toRomanLevel(lv) {
    const n = Math.max(1, Number(lv) || 1);
    return n === 1 ? 'Ⅰ' : (n === 2 ? 'Ⅱ' : (n === 3 ? 'Ⅲ' : `Lv.${n}`));
}

const INITIAL_TERRAIN_TO_BIOME = Object.freeze({
    brick_kiln: 'yard',
    riverbank: 'river',
    farmland: 'farm',
    scrapyard: 'scrapyard',
    highway_gate: 'gate',
    fortress_wall: 'wall',
    substation: 'substation',
    isoTerrain: 'yard',
    deskMapBg: 'yard',
    zoneRiverOil: 'river',
    zoneRiverDesk: 'river',
    zoneFarmOil: 'farm',
    zoneFarmDesk: 'farm',
    zoneScrapyardOil: 'scrapyard',
    zoneScrapyardDesk: 'scrapyard',
    zoneGateOil: 'gate',
    zoneGateDesk: 'gate',
    zoneWallOil: 'wall',
    zoneWallDesk: 'wall',
    zoneSubstationOil: 'substation',
    zoneSubstationDesk: 'substation',
});

export function resolveInitialTerrainMapUrl(initialTerrain = null, viewMode = 'oil', timePhase = 'dusk') {
    const mode = viewMode === 'desk' ? 'desk' : 'oil';
    if (!initialTerrain || typeof initialTerrain !== 'object') {
        return mode === 'desk' ? getDeskMapBgUrl() : getIsoTerrainUrl(timePhase);
    }
    const artKey = mode === 'desk'
        ? String(initialTerrain.deskArtKey || '').trim()
        : String(initialTerrain.oilArtKey || '').trim();
    const terrainId = String(initialTerrain.terrainId || '').trim().toLowerCase();
    const mappedBiome = INITIAL_TERRAIN_TO_BIOME[artKey]
        || INITIAL_TERRAIN_TO_BIOME[terrainId]
        || 'yard';
    return getZoneTerrainUrl({ biome: mappedBiome }, mode, timePhase);
}

// 地图浮动气泡/路标的四边防裁切钳位与边缘锚点计算（靠右向左内缩、靠左向右内缩、靠上向下展开、靠下向上展开）
export function resolvePinEdgePlacement(rawX, rawY, {
    minX = 5,
    maxX = 95,
    minY = 12,
    maxY = 92,
    leftThreshold = 32,
    rightThreshold = 68,
    topThreshold = 20,
    bottomThreshold = null,
} = {}) {
    const numX = Number(rawX);
    const numY = Number(rawY);
    const x = Math.max(minX, Math.min(maxX, Number.isFinite(numX) ? numX : 50));
    const y = Math.max(minY, Math.min(maxY, Number.isFinite(numY) ? numY : 45));
    const edgeAlign = x >= rightThreshold ? 'right' : (x <= leftThreshold ? 'left' : 'center');
    let edgeValign = 'bottom';
    if (y <= topThreshold) {
        edgeValign = 'top';
    } else if (bottomThreshold !== null) {
        edgeValign = y >= bottomThreshold ? 'bottom' : 'middle';
    }
    return { x, y, edgeAlign, edgeValign };
}

// 新版人居生活化旧砖窑庭院（1376×768）精准坐标表（锚定中央红砖广场与四周石砌分区地基，零重叠且饱满聚气）
const OIL_PAD_COORDS_BY_ID = Object.freeze({
    'lot-core': { xPct: 50.5, yPct: 49.5 },
    'lot-1b': { xPct: 58.5, yPct: 22.8 },
    'lot-1a': { xPct: 75.0, yPct: 36.8 },
    'lot-1d': { xPct: 74.8, yPct: 61.0 },
    'lot-2a': { xPct: 60.5, yPct: 74.2 },
    'lot-2b': { xPct: 38.8, yPct: 74.2 },
    'lot-1c': { xPct: 33.2, yPct: 38.8 },
});

// 新版牛皮纸布防图与油画 100% 像素对齐坐标表
const DESK_PAD_COORDS_BY_ID = Object.freeze({
    'lot-core': { xPct: 51.63, yPct: 48.16 },
    'lot-1b': { xPct: 56.81, yPct: 28.46 },
    'lot-1a': { xPct: 67.02, yPct: 38.95 },
    'lot-1d': { xPct: 67.07, yPct: 57.54 },
    'lot-2a': { xPct: 57.84, yPct: 67.86 },
    'lot-2b': { xPct: 43.77, yPct: 67.42 },
    'lot-1c': { xPct: 41.04, yPct: 39.81 },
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

// 2.5D 等距地基投影布局：按油画实景/布防图纸双态精确命中坐标并按 Y 深度排序
export function computeIsoLayout(lots, viewMode = 'oil') {
    const coordsMap = viewMode === 'desk' ? DESK_PAD_COORDS_BY_ID : OIL_PAD_COORDS_BY_ID;
    const ringLayout = computeRingLayout(lots);
    const placed = ringLayout.placed.map((item) => {
        const preset = coordsMap[item.lot.id];
        let xPct;
        let yPct;
        if (viewMode === 'desk' && Number.isFinite(Number(item.lot.xDesk)) && Number.isFinite(Number(item.lot.yDesk))) {
            xPct = Number(item.lot.xDesk);
            yPct = Number(item.lot.yDesk);
        } else if (viewMode !== 'desk' && Number.isFinite(Number(item.lot.xOil)) && Number.isFinite(Number(item.lot.yOil))) {
            xPct = Number(item.lot.xOil);
            yPct = Number(item.lot.yOil);
        } else if (preset) {
            xPct = preset.xPct;
            yPct = preset.yPct;
        } else if (item.lot.ring === 0) {
            xPct = 50;
            yPct = 50.5;
        } else {
            const rad = (item.angleDeg * Math.PI) / 180;
            const rx = item.lot.ring === 1 ? 22 : 30;
            const ry = item.lot.ring === 1 ? 18 : 24;
            xPct = Math.max(16, Math.min(82, 50 + Math.cos(rad) * rx));
            yPct = Math.max(24, Math.min(76, 50 + Math.sin(rad) * ry));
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

export function renderImmersiveEventStatusBarHtml(rec) {
    if (!rec || typeof rec !== 'object' || rec.engaged !== true) return '';
    const phase = String(rec.phase || '');
    if (!phase || phase === 'idle' || phase === 'resolved') return '';
    const id = String(rec.id || rec.eventId || '');
    const title = String(rec.title || rec.badgeLabel || '营地事件');
    const segIdx = Number.isInteger(rec.segmentIndex) ? rec.segmentIndex : 1;
    const maxSeg = Number.isInteger(rec.maxSegments) ? rec.maxSegments : 6;
    const summary = String(rec.pendingAction?.summary || rec.pendingAction?.label || title);
    const abandonTitle = rec.meta?.kind === 'npc_visit'
        ? '放弃本事件，后果等同于「改日再聊」并解锁主角'
        : '放弃本事件，后果等同于「不管了」并解锁主角';

    if (phase === 'processing' || phase === 'generating') {
        return `
          <div class="igs-camp-event-status-bar" data-camp-event-status-bar="processing" data-event-id="${escapeHtml(id)}">
            <span class="igs-camp-evbar-dot" data-pulse="1" aria-hidden="true"></span>
            <span class="igs-camp-evbar-copy">
              <strong>主角正在进行：${escapeHtml(summary)}</strong>
              <em>「${escapeHtml(title)}」</em>
            </span>
            <div class="igs-camp-evbar-actions">
              <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(id)}" title="${escapeHtml(abandonTitle)}">放弃</button>
            </div>
          </div>
        `;
    }

    if (phase === 'segment-ready' || phase === 'viewing') {
        const subText = rec.isConclusionSegment
            ? `「${title}」结局已就绪`
            : `「${title}」已就绪 · 等待继续`;
        return `
          <div class="igs-camp-event-status-bar" data-camp-event-status-bar="segment-ready" data-event-id="${escapeHtml(id)}">
            <span class="igs-camp-evbar-dot" data-ready="1" aria-hidden="true"></span>
            <span class="igs-camp-evbar-copy">
              <strong>事件待继续</strong>
              <em>${escapeHtml(subText)}</em>
            </span>
            <div class="igs-camp-evbar-actions">
              <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-immersive-event" data-mode="continue" data-event-id="${escapeHtml(id)}">继续观看</button>
            </div>
          </div>
        `;
    }

    if (phase === 'failed') {
        const errText = String(rec.lastError?.message || rec.lastError || '后台生成中断，未自动重发');
        return `
          <div class="igs-camp-event-status-bar" data-camp-event-status-bar="failed" data-event-id="${escapeHtml(id)}">
            <span class="igs-camp-evbar-dot" data-bad="1" aria-hidden="true"></span>
            <span class="igs-camp-evbar-copy">
              <strong>事件中断 · 「${escapeHtml(title)}」</strong>
              <em>${escapeHtml(errText)}</em>
            </span>
            <div class="igs-camp-evbar-actions">
              <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="retry-immersive-event" data-event-id="${escapeHtml(id)}">重试</button>
              <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="force-resolve-immersive-event" data-event-id="${escapeHtml(id)}">强制结案</button>
              <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(id)}" title="${escapeHtml(abandonTitle)}">放弃</button>
            </div>
          </div>
        `;
    }

    if (phase === 'force-resolve-pending') {
        const diagText = String(rec.forceResolveDiagnostic?.message || `已达段数上限（${segIdx}/${maxSeg}段）但未检出结案标记`);
        const hasSegBody = Array.isArray(rec.segments) && rec.segments.some((s) => s && typeof s.body === 'string' && s.body.trim());
        return `
          <div class="igs-camp-event-status-bar" data-camp-event-status-bar="force-resolve-pending" data-event-id="${escapeHtml(id)}">
            <span class="igs-camp-evbar-dot" data-warn="1" aria-hidden="true"></span>
            <span class="igs-camp-evbar-copy">
              <strong>已达上限待结案 · 「${escapeHtml(title)}」</strong>
              <em>${escapeHtml(diagText)}</em>
            </span>
            <div class="igs-camp-evbar-actions">
              ${hasSegBody ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-immersive-event" data-mode="continue" data-event-id="${escapeHtml(id)}">继续观看</button>` : ''}
              <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="force-resolve-immersive-event" data-event-id="${escapeHtml(id)}">强制结案</button>
              <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(id)}" title="${escapeHtml(abandonTitle)}">放弃</button>
            </div>
          </div>
        `;
    }

    return '';
}

function renderCommandMap(hud, command, survivors, terrainUrl) {
    const recon = `<button type="button" data-camp-action="start-camp-work" data-work-kind="recon" data-target-id="${escapeHtml(hud.id)}"
        ${command.reconBusy || !hud.reconRemaining ? 'disabled' : ''}>${command.reconBusy ? '核查中' : hud.reconRemaining ? '外围核查 · 粮1 水1' : '外围已查'}</button>`;
    const unknown = hud.responseMode === 'unknown';
    const markers = unknown ? `<div class="igs-command-pin igs-command-unknown" style="left:52%;top:47%"><strong>外围异动</strong>${recon}</div>`
        : command.zones.map(zone => {
            const guard = survivors?.byId?.[zone.survivorId];
            const labels = zone.preps.concat(zone.pending).map(id => {
                const name = getCounterPrepDef(id)?.name || id;
                return `<small>${escapeHtml(name.split('与')[0])}${zone.pending.includes(id) ? ' · 施工' : ''}</small>`;
            }).join('');
            return `<button type="button" class="igs-command-pin" data-camp-action="command-zone" data-zone-key="${zone.key}"
                aria-expanded="${zone.key === command.selected}" style="left:${zone.xPct}%;top:${zone.yPct}%">
                <strong>${zone.label}<span>${zone.preps.length + zone.pending.length}/${zone.maxPreps}</span></strong>
                ${labels}<small>${escapeHtml(guard?.name || '未派人')}</small></button>`;
        }).join('');
    return `<div class="igs-camp-map-scroller" data-camp-map-scroller="1">
        <div class="igs-camp-ring-stage igs-camp-iso-stage igs-camp-painterly-stage" data-camp-ring-stage data-view-mode="desk" data-cam-3d="0" data-camp-walk-surface="0">
          <img class="igs-camp-terrain-bg" src="${escapeHtml(terrainUrl)}" alt="" decoding="sync" draggable="false">
          ${markers}
        </div>
      </div>
      <section class="igs-command-title">
        <small>情报 ${hud.intelLevel} / ${hud.maxIntel}</small><h2>${hud.modeTitle}</h2>
        <div>${escapeHtml(hud.displayTitle)}</div><div data-live-threat-countdown="1">${escapeHtml(hud.timing.gameText)} · 剩余：${escapeHtml(hud.timing.realText)}</div>
        ${!unknown && hud.intelLevel < hud.maxIntel ? recon : ''}
      </section>
      ${command.card}
      <nav class="igs-command-policy" aria-label="危机方针">
        ${hud.stances.map(s => `<button type="button" data-camp-action="command-stance" data-stance="${s.key}" aria-pressed="${s.key === hud.activeStance}">${s.label}</button>`).join('')}
        <span>${escapeHtml(command.readiness)}</span>
        <button type="button" data-camp-action="exit-command">退出指挥</button>
      </nav>`;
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
    urgentAlertHtml = '',
    objectivesHtml = '',
    viewMode = 'oil',
    threatHud = null,
    command = null,
    realtimeInfo = null,
    immersiveEvent = null,
    engagedImmersiveEvent = null,
    eventStatesById = {},
    activeZone = null,
    unlockedZones = [],
    portals = [],
    clueMarkers = [],
    threatTraces = [],
    homesteadData = null,
    activeQuests = [],
    expandableFrontiers = [],
    liveTaskMap = null,
    customRegistry = null,
    heatmapLayer = 'none',
    powerGrid = null,
    thermalReport = null,
    zoneSpec = null,
    adjacencyReport = null,
} = {}) {
    const mode = viewMode === 'desk' ? 'desk' : 'oil';
    const isDesk = mode === 'desk';
    const activeHeatmap = ['power', 'thermal', 'adjacency'].includes(heatmapLayer) ? heatmapLayer : 'none';
    const zoneId = activeZone?.id || 'kiln_yard';
    const zoneBiome = activeZone?.biome || 'yard';
    const unlockedRing = Number.isInteger(camp?.unlockedRing) ? camp.unlockedRing : 1;
    const slotIdx = Number.isInteger(clock?.slot) ? clock.slot : (Number(clock?.slotIndex) || 0);
    const timePhase = slotIdx === 0 ? 'morning' : (slotIdx === 1 ? 'noon' : (slotIdx === 2 ? 'dusk' : 'night'));
    const initialTerrain = camp?.initialTerrain && typeof camp.initialTerrain === 'object' ? camp.initialTerrain : null;
    const isInitialCampZone = !activeZone || zoneId === 'kiln_yard' || zoneBiome === 'yard';
    const terrainUrl = (isInitialCampZone && initialTerrain)
        ? resolveInitialTerrainMapUrl(initialTerrain, mode, timePhase)
        : (activeZone
            ? getZoneTerrainUrl(activeZone, mode, timePhase)
            : (isDesk ? getDeskMapBgUrl() : getIsoTerrainUrl(timePhase)));

    if (command && isDesk && threatHud) return renderCommandMap(threatHud, command, survivors, terrainUrl);
    const bDefs = getBuildingDefsMap(config, customRegistry);
    const zoneLots = getLotsForZone(camp, zoneId);
    const layout = computeIsoLayout(zoneLots, mode);
    const outerLockedOverlay = '';

    const outOnExpIds = new Set();
    for (const exp of Array.isArray(activeExpeditions) ? activeExpeditions : []) {
        if (exp && exp.status === 'active') {
            for (const id of exp.squad || []) outOnExpIds.add(id);
        }
    }
    const activeRoamerIds = new Set(
        (Array.isArray(roamers) ? roamers : []).map((r) => r?.id).filter(Boolean),
    );

    const nodes = layout.placed.map(({ lot, xPct, yPct, zIndex }) => {
        const isSelected = lot.id === selectedLotId;
        const needsClear = Boolean(lot.needsClear);
        const isLocked = !lot.unlocked && !needsClear;
        const proj = lot.project && lot.project.status === 'building' ? lot.project : null;
        const bDef = lot.building ? bDefs.get(lot.building.buildingId) : null;
        const pDef = proj ? bDefs.get(proj.buildingId) : null;
        const customBp = lot.building ? (customRegistry?.byId?.[lot.building.buildingId] || null) : null;
        const isEmpty = !lot.building && !proj && !needsClear;
        if (!isDesk && (isLocked || needsClear)) return '';
        if (!isDesk && isEmpty) {
            // 全景只留实际地基命中区；其余地面仍可自由漫步。
            return `<button type="button" class="igs-camp-plot" data-camp-select-lot="${escapeHtml(lot.id)}"
                data-lot-x="${xPct}" data-lot-y="${yPct}" data-selected="${isSelected ? '1' : '0'}"
                aria-label="建造 · ${escapeHtml(lot.label || '空地')}" style="left:${xPct}%;top:${yPct}%">
              <span>${escapeHtml(lot.label || '空地')} · 可建造</span>
            </button>`;
        }
        const curLevel = lot.building?.level || 1;
        const kind = lot.building
            ? resolveBuildingKind(lot.building.buildingId, bDef?.category)
            : (proj ? resolveBuildingKind(proj.buildingId, pDef?.category) : (needsClear ? 'debris' : 'empty'));

        let modelHtml = '';
        let nameText = lot.label || lot.id;
        let metaText = '';
        let liveMetaAttrs = '';
        let progressHtml = '';
        let isRunning = false;
        let fxHtml = '';
        let assignedIds = [];
        let pipStatus = 'empty';
        let clearActionHtml = '';

        if (needsClear) {
            pipStatus = 'locked';
            modelHtml = `<span class="igs-desk-debris-mark" aria-hidden="true"><span>清障</span></span>`;
            const costBits = Object.entries(lot.clearCost || { wood: 4, scrap: 2 })
                .filter(([, v]) => Number(v) > 0)
                .map(([k, v]) => `${k === 'wood' ? '木' : (k === 'scrap' ? '铁' : k)}${v}`)
                .join(' ');
            metaText = `待清障${costBits ? ` · 耗 ${costBits}` : ''}${lot.clearBonusKw ? ` · +${lot.clearBonusKw}kW` : ''}`;
            clearActionHtml = `<button type="button" class="igs-lot-clear-btn" data-camp-action="lot-clear" data-lot-id="${escapeHtml(lot.id)}" title="清理废墟障碍解锁新地块并获得惊喜奖励">清障拓地</button>`;
        } else if (isLocked) {
            pipStatus = 'locked';
            if (isDesk) {
                modelHtml = `<span class="igs-desk-locked-mark" aria-hidden="true"><span>×</span></span>`;
            } else {
                modelHtml = `<img class="igs-camp-art-img igs-iso-model-img igs-iso-locked-img" src="${escapeHtml(getLockedPadIsoUrl())}" width="112" height="112" alt="未解锁废墟" decoding="async" draggable="false">`;
            }
            metaText = `R${lot.ring} 废墟封锁`;
        } else if (proj) {
            pipStatus = 'build';
            const pct = proj.buildDays > 0 ? Math.min(100, Math.round((proj.progress / proj.buildDays) * 100)) : 100;
            assignedIds = (Array.isArray(proj.workers) ? proj.workers : []).filter((id) => !outOnExpIds.has(id));
            const workers = assignedIds.length;
            if (isDesk) {
                const skUrl = getDeskSketchUrl(proj.buildingId, pDef?.category, proj.kind !== 'upgrade');
                modelHtml = `<img class="igs-camp-art-img igs-desk-sketch-img igs-desk-sketch-building" src="${escapeHtml(skUrl)}" width="128" height="128" alt="施工中" decoding="async" draggable="false">`;
            } else if (proj.kind === 'upgrade' && lot.building) {
                modelHtml = isoBuildingArtImg(lot.building.buildingId, curLevel, bDef?.category, 120, 'igs-iso-model-img igs-iso-model-upgrading', pDef?.name || proj.buildingId);
            } else {
                modelHtml = `<img class="igs-camp-art-img igs-iso-model-img igs-iso-model-building" src="${escapeHtml(getConstructionIsoUrl())}" width="118" height="118" alt="施工中" decoding="async" draggable="false">`;
            }
            nameText = `${pDef?.name || proj.buildingId}${proj.kind === 'upgrade' ? ` ↑${toRomanLevel(proj.targetLevel)}` : ''}`;
            const liveBuildTask = liveTaskMap instanceof Map ? liveTaskMap.get(`build:${lot.id}`) : null;
            const livePct = liveBuildTask ? liveBuildTask.liveProgressPct : pct;
            const prefix = proj.kind === 'upgrade' ? '扩建 ' : '施工 ';
            if (workers) liveMetaAttrs = ` data-live-job-rem="build:${escapeHtml(lot.id)}" data-live-job-prefix="${prefix}"`;
            metaText = workers > 0
                ? `${prefix}${livePct}%${liveBuildTask ? ` · 剩余：${liveBuildTask.liveRemainingText}` : ` · ${workers}人`}`
                : `待派工 · ${proj.progress}/${proj.buildDays}天`;
            progressHtml = `<div class="igs-lot-progress"><div class="igs-lot-progress-bar" data-live-job-bar="build:${escapeHtml(lot.id)}" style="width:${livePct}%"></div></div>`;
            if (!isDesk) fxHtml = renderBuildingFxHtml(kind, { building: true, level: proj.targetLevel || 1 });
        } else if (lot.building) {
            const lvDef = (curLevel >= 3 && lot.building.branch && bDef?.branches?.[lot.building.branch])
                ? bDef.branches[lot.building.branch]
                : bDef?.levels?.[curLevel - 1];
            const slots = resolveBuildingWorkerSlots(bDef, lvDef);
            assignedIds = (Array.isArray(lot.workers) ? lot.workers : []).filter((id) => !outOnExpIds.has(id));
            const workers = assignedIds.length;
            isRunning = lot.powerEnabled !== false && (workers > 0 || !isManufacturingBuilding(lot.building.buildingId, bDef));
            pipStatus = isRunning ? 'run' : 'idle';
            if (customBp && customBp.visualSpec) {
                const fallbackUrl = getKitbashShellFallbackUrl(customBp, { viewMode: mode, level: curLevel });
                const imgCls = isDesk
                    ? `igs-camp-art-img igs-desk-sketch-img ${isRunning ? 'igs-desk-running' : 'igs-desk-idle'}`
                    : `igs-camp-art-img igs-iso-model-img ${isRunning ? 'igs-iso-running' : 'igs-iso-idle'}`;
                const spriteSize = isDesk ? 128 : (curLevel >= 2 ? 128 : 118);
                modelHtml = `<img class="${imgCls}" src="${escapeHtml(fallbackUrl)}" data-kitbash-lot-img="${escapeHtml(customBp.id)}" data-kitbash-mode="${mode}" width="${spriteSize}" height="${spriteSize}" alt="${escapeHtml(bDef?.name || customBp.name || lot.building.buildingId)}" decoding="async" draggable="false">`;
            } else if (isDesk) {
                const skUrl = getDeskSketchUrl(lot.building.buildingId, bDef?.category || 'facility', false);
                modelHtml = `<img class="igs-camp-art-img igs-desk-sketch-img ${isRunning ? 'igs-desk-running' : 'igs-desk-idle'}" src="${escapeHtml(skUrl)}" width="128" height="128" alt="${escapeHtml(bDef?.name || lot.building.buildingId)}" decoding="async" draggable="false">`;
            } else {
                const spriteSize = lot.ring === 0 ? 136 : (curLevel >= 2 ? 128 : 118);
                modelHtml = isoBuildingArtImg(
                    lot.building.buildingId,
                    curLevel,
                    bDef?.category || 'facility',
                    spriteSize,
                    `igs-iso-model-img ${isRunning ? 'igs-iso-running' : 'igs-iso-idle'}`,
                    bDef?.name || lot.building.buildingId,
                );
            }
            const branchSuffix = lot.building.branch ? `${lot.building.branch}` : '';
            const customTag = customBp ? ' · 自创' : '';
            nameText = `${bDef?.name || lot.building.buildingId} · ${toRomanLevel(curLevel)}${branchSuffix}${customTag}`;
            metaText = lot.powerEnabled === false
                ? '已拉闸停电'
                : (slots > 0
                    ? (workers > 0 ? `值守 ${workers}/${slots}` : isRunning ? '无人值守 · 低效运转' : '无人值守 · 停工')
                    : (lot.ring === 0 ? '据点核心' : '正常运转'));
            if (!isDesk) {
                nameText = `${bDef?.name || lot.building.buildingId}${branchSuffix}${customTag}`;
                metaText = `Lv.${curLevel}${slots ? ` · ${workers}/${slots}` : ''}${lot.powerEnabled === false ? ' · 停电' : ''}`;
            }
            if (!isDesk) fxHtml = renderBuildingFxHtml(kind, { running: isRunning, level: curLevel });
        } else {
            pipStatus = 'empty';
            if (isDesk) {
                modelHtml = `<span class="igs-desk-empty-mark" aria-hidden="true"><span>+</span></span>`;
            } else {
                modelHtml = `<span class="igs-iso-empty-pad igs-oil-survey-mark" aria-hidden="true"><span class="igs-iso-empty-plus">+</span></span>`;
            }
            metaText = `勘定营位 · R${lot.ring}`;
        }

        // 功能分离：布防图纸专注工程规划与战术批注，彻底不渲染建筑挂靠小人头像（仅油画实景显示）
        const hangingWorkersHtml = isDesk
            ? ''
            : renderHangingWorkersHtml({
                workerIds: assignedIds.filter((id) => !activeRoamerIds.has(id)),
                survivors,
                portraitUrls,
                locationLabel: `${nameText}（${lot.label || lot.id}）`,
                isBuild: Boolean(proj),
            });
        // 布防图纸上额外标注受损耐久提醒（< 95% 时标红），油画实景只做视觉呈现
        if (isDesk && lot.building && Number.isFinite(Number(lot.durability)) && Number(lot.durability) < 95) {
            metaText = `${metaText} · 耐久 ${Math.round(Number(lot.durability))}%`;
        }

        let widthPct;
        if (isDesk) {
            widthPct = isEmpty ? 6.2 : (isLocked ? 7.0 : (kind === 'hearth' ? 11.4 : 10.2));
        } else {
            widthPct = isEmpty ? 6.8 : (isLocked ? 10.4 : (kind === 'hearth' ? 15.2 : (kind === 'watchtower' ? 14.4 : 13.6)));
        }
        // 热力层叠加角标（⚡电网 / 🔥热网 / 🔗邻接）
        let heatmapBadgeHtml = '';
        if (activeHeatmap !== 'none' && lot.building) {
            if (activeHeatmap === 'power') {
                const pEntry = powerGrid?.lotPowerMap?.[lot.id] || null;
                if (pEntry) {
                    if (pEntry.halted) {
                        heatmapBadgeHtml = '<span class="igs-lot-heatmap-badge" data-heatmap-kind="power" data-tone="bad">⚠ 故障停机</span>';
                    } else if (!pEntry.powerEnabled) {
                        heatmapBadgeHtml = '<span class="igs-lot-heatmap-badge" data-heatmap-kind="power" data-tone="warn">🔌 已拉闸</span>';
                    } else if (pEntry.genKw > 0) {
                        heatmapBadgeHtml = `<span class="igs-lot-heatmap-badge" data-heatmap-kind="power" data-tone="good">⚡ +${pEntry.genKw}kW</span>`;
                    } else if (pEntry.drawKw > 0) {
                        const tone = pEntry.powered ? 'accent' : 'bad';
                        heatmapBadgeHtml = `<span class="igs-lot-heatmap-badge" data-heatmap-kind="power" data-tone="${tone}">⚡ -${pEntry.drawKw}kW${pEntry.powered ? '' : ' 缺电'}</span>`;
                    }
                }
            } else if (activeHeatmap === 'thermal') {
                const zTh = thermalReport?.byZone?.[zoneId] || null;
                const heatOut = Number(bDef?.heatOutput || 0);
                const covPct = zTh ? Math.round((Number(zTh.coverageRatio) || 0) * 100) : 100;
                const tone = zTh && zTh.frostbiteRisk >= 0.35 ? 'bad' : (heatOut > 0 ? 'good' : 'accent');
                const txt = heatOut > 0 ? `🔥 产热+${heatOut}` : `🔥 供暖${covPct}%`;
                heatmapBadgeHtml = `<span class="igs-lot-heatmap-badge" data-heatmap-kind="thermal" data-tone="${tone}">${txt}</span>`;
            } else if (activeHeatmap === 'adjacency') {
                const adjEntry = adjacencyReport?.byLot?.[lot.id] || null;
                const bits = [];
                let tone = 'accent';
                if (adjEntry) {
                    if (adjEntry.effDelta > 0) { bits.push(`+${Math.round(adjEntry.effDelta * 100)}%效`); tone = 'good'; }
                    if (adjEntry.heatBonus > 0) { bits.push(`+${adjEntry.heatBonus}热`); tone = 'good'; }
                    if (adjEntry.powerSaveRatio > 0) { bits.push(`-${Math.round(adjEntry.powerSaveRatio * 100)}%耗电`); tone = 'good'; }
                    if (adjEntry.pollutionPenalty > 0) { bits.push(`污染-${adjEntry.pollutionPenalty}士气`); tone = 'bad'; }
                }
                if (bits.length) {
                    heatmapBadgeHtml = `<span class="igs-lot-heatmap-badge" data-heatmap-kind="adjacency" data-tone="${tone}">🔗 ${escapeHtml(bits.join(' · '))}</span>`;
                }
            }
        }

        const nodeZ = isSelected ? 90 : zIndex;
        return `
          <div
            class="igs-iso-lot-anchor igs-painterly-anchor"
            data-lot-anchor="${escapeHtml(lot.id)}"
            data-lot-id="${escapeHtml(lot.id)}"
            data-selected="${isSelected ? '1' : '0'}"
            data-building-kind="${escapeHtml(kind)}"
            data-needs-clear="${needsClear ? '1' : '0'}"
            style="left:${xPct.toFixed(2)}%;top:${yPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;z-index:${nodeZ};"
          >
            ${hangingWorkersHtml}
            <button
              type="button"
              class="igs-camp-lot-node igs-painterly-lot-node"
              data-camp-select-lot="${escapeHtml(lot.id)}"
              data-lot-x="${xPct.toFixed(1)}"
              data-lot-y="${yPct.toFixed(1)}"
              data-oil-use="${!isDesk ? '1' : '0'}"
              data-ring="${lot.ring}"
              data-selected="${isSelected ? '1' : '0'}"
              data-locked="${isLocked ? '1' : '0'}"
              data-needs-clear="${needsClear ? '1' : '0'}"
              data-empty="${isEmpty ? '1' : '0'}"
              data-building-project="${proj ? '1' : '0'}"
              data-running="${isRunning ? '1' : '0'}"
              data-building-kind="${escapeHtml(kind)}"
              data-level="${lot.building ? curLevel : 0}"
              title="${escapeHtml(`${nameText}（${metaText}）`)}"
            >
              <span class="igs-iso-model-stage igs-painterly-model-stage">
                ${modelHtml}
                ${fxHtml}
              </span>
              <span class="igs-oil-pip" data-status="${pipStatus}" aria-hidden="true"></span>
              ${heatmapBadgeHtml}
              <span class="igs-iso-plate igs-painterly-plate">
                <span class="igs-lot-name">${escapeHtml(nameText)}</span>
                <span class="igs-lot-meta"${liveMetaAttrs}>${escapeHtml(metaText)}</span>
                ${progressHtml}
              </span>
            </button>
            ${clearActionHtml}
          </div>
        `;
    }).join('');

    // 功能分离：布防图纸不显示漫步小人、路标与物证微光；事件气泡按 3b45b5a1 设计在双视角均展示冷光脉冲提示（通过 data-view-mode 区分样式），油画实景额外承载小人与全部现场要素！
    const roamerNodes = isDesk ? '' : (Array.isArray(roamers) ? roamers : []).map((r) => {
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
    const curDayNum = Math.max(1, Number(clock?.day) || 1);
    const placedBubbleBoxes = [];
    const computeBubbleBox = (rawX, rawY, estW, estH) => {
        const place = resolvePinEdgePlacement(rawX, rawY);
        const x0 = place.edgeAlign === 'right'
            ? (place.x - estW)
            : (place.edgeAlign === 'left' ? place.x : (place.x - estW / 2));
        const x1 = x0 + estW;
        const y0 = place.edgeValign === 'top' ? place.y : (place.y - estH);
        const y1 = y0 + estH;
        return { ...place, x0, x1, y0, y1 };
    };
    const eventBubblesHtml = visibleEvents.map((ev) => {
        const isHandling = Boolean(ev._handling || (activeHandlingEvent && ev.id === activeHandlingEvent.id));
        const evImState = (eventStatesById && eventStatesById[ev.id])
            || (immersiveEvent && (immersiveEvent.linkedEventId === ev.id || immersiveEvent.id === ev.id || immersiveEvent.meta?.linkedEventId === ev.id) ? immersiveEvent : null);
        const imPhase = evImState?.phase || '';
        const isEngagedSeg = Boolean(evImState?.engaged);
        const isImProcessing = imPhase === 'processing' || (imPhase === 'generating' && isEngagedSeg);
        const isContinueReady = (imPhase === 'segment-ready' && isEngagedSeg)
            || (imPhase === 'viewing' && isEngagedSeg)
            || imPhase === 'outcome-ready';
        const isImFailed = imPhase === 'failed' || imPhase === 'error';
        const isImForceResolve = imPhase === 'force-resolve-pending';
        const isPregenReady = (imPhase === 'segment-ready' && !isEngagedSeg)
            || (imPhase === 'opening-ready'
                && (Number.isInteger(evImState?.openingOrdinal) || Boolean(evImState?.staged && evImState?.openingBody)));
        const hasExpiresDay = Number.isFinite(Number(ev?.expiresDay));
        const remainDiff = hasExpiresDay ? Math.max(0, Math.floor(Number(ev.expiresDay)) - curDayNum) : null;
        const windowLabel = remainDiff === null
            ? ''
            : (remainDiff === 0 ? '今日截止' : `剩余 ${remainDiff + 1} 天`);
        const windowUrgent = remainDiff === 0;
        const isAiEv = Boolean(ev.aiGenerated);
        const shortName = ev.badgeLabel || ev.title || '营地事件';
        const pendingSummary = String(evImState?.pendingAction?.summary || evImState?.pendingAction?.label || '').trim();
        const lockedBusy = isHandling || isImProcessing;
        let actionAttr = 'open-special-event';
        let modeAttr = '';
        let icon = ev.kind === 'urgent' ? '!' : '◆';
        let label = shortName;
        let titleAttr = isLeadAway ? `${ev.title || shortName} · 外出中` : (ev.title || shortName);
        if (isContinueReady) {
            actionAttr = 'open-immersive-event';
            modeAttr = imPhase === 'outcome-ready' ? ' data-mode="outcome"' : ' data-mode="continue"';
            icon = '★';
            label = imPhase === 'outcome-ready' ? `处理完毕 · ${shortName}` : `继续观看 · ${shortName}`;
            titleAttr = evImState?.isConclusionSegment
                ? `「${ev.title || shortName}」结案段落已就绪，点击继续观看`
                : `「${ev.title || shortName}」下一段已就绪，点击继续观看`;
        } else if (isImForceResolve) {
            actionAttr = 'open-special-event';
            icon = '⚠';
            label = `待结案 · ${shortName}`;
            titleAttr = evImState?.forceResolveDiagnostic?.message || '已达段数上限，请强制结案或放弃';
        } else if (isImFailed) {
            actionAttr = imPhase === 'error' ? 'retry-immersive-event' : 'open-special-event';
            icon = '!';
            label = isEngagedSeg ? `中断 · ${shortName}` : `重试 · ${shortName}`;
            titleAttr = evImState?.lastError?.message || evImState?.lastError || '现场处置中断';
        } else if (lockedBusy) {
            actionAttr = '';
            icon = '▶';
            label = pendingSummary ? `主角正在进行：${pendingSummary}` : `主角正在进行：${shortName}`;
            titleAttr = pendingSummary ? `主角正在进行：${pendingSummary}` : `正在现场处理：${ev.title || shortName}`;
        } else if (isPregenReady) {
            icon = '⚡';
            label = shortName;
            titleAttr = ev.title || shortName;
        }
        const showWindowTag = Boolean(windowLabel && !lockedBusy && !isContinueReady && !isImFailed && !isImForceResolve);
        const estTextLen = String(label || '').length + (showWindowTag ? String(windowLabel).length + 2 : 0);
        const estW = Math.min(32, Math.max(16, estTextLen * 1.9 + 5));
        const estH = 8.0;

        let rawEx = Number.isFinite(Number(ev.xPct)) ? Number(ev.xPct) : 50;
        let rawEy = Number.isFinite(Number(ev.yPct)) ? Number(ev.yPct) : 45;
        if (!isHandling && !isImProcessing && ev.anchorType === 'npc' && ev.npcId && typeof getActorPosition === 'function') {
            const pos = getActorPosition(ev.npcId);
            if (pos) {
                rawEx = pos.x;
                rawEy = Math.max(12, pos.y - 10);
            }
        } else if (!isHandling && !isImProcessing && ev.anchorType === 'lot' && ev.anchorId && lotCoordLookup.has(ev.anchorId)) {
            const lc = lotCoordLookup.get(ev.anchorId);
            rawEx = lc.x;
            rawEy = Math.max(12, lc.y - 11);
        }
        // 防重叠错位 + 边缘锚点 AABB 碰撞检测（任何情况均保证经过边界钳位，绝不逃逸出界）
        const offsets = [
            [0, 0], [0, 9.5], [0, -9.5], [0, 18.5], [0, -18.5],
            [-16, 0], [16, 0], [-16, 9.5], [16, 9.5], [-16, -9.5], [16, -9.5],
        ];
        let chosen = null;
        for (const [dx, dy] of offsets) {
            const cand = computeBubbleBox(rawEx + dx, rawEy + dy, estW, estH);
            const collides = placedBubbleBoxes.some(
                (b) => cand.x0 < b.x1 + 1.5 && cand.x1 + 1.5 > b.x0 && cand.y0 < b.y1 + 1.2 && cand.y1 + 1.2 > b.y0,
            );
            if (!collides) {
                chosen = cand;
                break;
            }
        }
        if (!chosen) {
            // 全部候选位碰撞时仍强制钳位并沿纵向微移，避免坐标失控或裁切
            chosen = computeBubbleBox(rawEx, rawEy + (placedBubbleBoxes.length % 2 === 0 ? 9.5 : -9.5), estW, estH);
        }
        placedBubbleBoxes.push(chosen);
        const ex = chosen.x;
        const ey = chosen.y;
        return `
          <button
            type="button"
            class="igs-iso-event-bubble"
            data-camp-action="${actionAttr}"${modeAttr}
            data-event-id="${escapeHtml(ev.id)}"
            data-event-kind="${escapeHtml(ev.kind || 'anomaly')}"
            data-edge-align="${chosen.edgeAlign}"
            data-edge-valign="${chosen.edgeValign}"
            data-view-mode="${mode}"
            data-cold-pulse="${lockedBusy ? '0' : '1'}"
            data-ai-event="${isAiEv ? '1' : '0'}"
            data-handling="${lockedBusy ? '1' : '0'}"
            data-pregen-ready="${isPregenReady ? '1' : '0'}"
            ${imPhase ? `data-im-phase="${escapeHtml(imPhase)}"` : ''}
            data-lead-away="${isLeadAway ? '1' : '0'}"
            style="left:${ex.toFixed(2)}%;top:${ey.toFixed(2)}%;${!lockedBusy && !isContinueReady && isLeadAway ? 'opacity:0.65;' : ''}"
            ${lockedBusy ? 'disabled' : ''}
            title="${escapeHtml(windowLabel ? `${titleAttr}（${windowLabel}）` : titleAttr)}"
          >
            <span class="igs-iso-event-dot" aria-hidden="true">${icon}</span>
            <span class="igs-iso-event-label">${escapeHtml(label)}</span>
            ${showWindowTag ? `<span class="igs-iso-event-window" data-urgent="${windowUrgent ? '1' : '0'}">${escapeHtml(windowLabel)}</span>` : ''}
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
            const elapsedHours = Math.max(0, (Number(exp.elapsedSlots) || 0) * 6);
            const elapsedTag = elapsedHours > 0 ? ` · 已离营 ${elapsedHours}h` : '';
            const hasEncounter = Boolean(exp.pendingEncounter && (Number(exp.storyTurns) || 0) >= 1);
            // 铁律：探险遭遇战一律先进入 IGS 剧情页，由剧情结束后弹窗触发战斗，绝不在据点直接开战！
            if (needsCmd || hasEncounter) {
                return `
                  <button
                    type="button"
                    class="igs-iso-exp-cmd-btn"
                    data-camp-action="command-expedition"
                    data-exp-id="${escapeHtml(exp.expId)}"
                    ${hasEncounter ? 'style="background:linear-gradient(135deg,rgba(148,38,44,0.95),rgba(72,20,26,0.95));color:#ffe4e6;box-shadow:0 8px 22px rgba(0,0,0,0.52),0 0 16px rgba(224,102,102,0.42);"' : ''}
                  >
                    <span class="igs-iso-exp-pulse" ${hasEncounter ? 'style="background:#ff7661;"' : ''} aria-hidden="true"></span>
                    <span>${hasEncounter ? '剧情遭遇 · 进入现场' : '小队需要指挥 · 进入决策'} · ${escapeHtml(exp.destName)}${escapeHtml(elapsedTag)}</span>
                  </button>
                `;
            }
            return `
              <button
                type="button"
                class="igs-iso-exp-pill"
                data-camp-action="command-expedition"
                data-exp-mode="led"
                data-exp-id="${escapeHtml(exp.expId)}"
                style="cursor:pointer;"
                title="点击切入探险剧情现场"
              >
                <span class="igs-iso-exp-dot" aria-hidden="true"></span>
                <span>${isRallying ? '集结出发' : '带队探险中'} · ${escapeHtml(exp.destName)}${escapeHtml(elapsedTag)}</span>
              </button>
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

    // 统计全营地（跨所有已解锁分区）正在运转的设施总数，切去农牧坡/外墙带时不误归零
    const runningCount = Object.values(camp?.lots || {}).filter((lot) => {
        if (!lot || !lot.building) return false;
        const bDef = bDefs.get(lot.building.buildingId);
        return lot.powerEnabled !== false && (lot.workers?.length || !isManufacturingBuilding(lot.building.buildingId, bDef));
    }).length;

    // 多段沉浸式 IGS 事件标（若该事件已绑定地图活跃事件，状态已直接合并到上面的单一事件气泡，绝不再重复叠出第二个气泡！）
    const imLinkedId = immersiveEvent?.linkedEventId || immersiveEvent?.meta?.linkedEventId || immersiveEvent?.id || null;
    const linkedImmersiveAlreadyOnMap = Boolean(
        imLinkedId
        && visibleEvents.some((e) => e && e.id === imLinkedId),
    );
    let immersiveEventPinHtml = '';
    if (
        immersiveEvent
        && !linkedImmersiveAlreadyOnMap
        && ['opening-ready', 'segment-ready', 'viewing', 'processing', 'generating', 'outcome-ready', 'error', 'failed', 'force-resolve-pending'].includes(immersiveEvent.phase)
    ) {
        const phase = immersiveEvent.phase;
        const isEng = Boolean(immersiveEvent.engaged);
        const rawIx = Number.isFinite(Number(immersiveEvent.xPct ?? immersiveEvent.meta?.xPct)) ? Number(immersiveEvent.xPct ?? immersiveEvent.meta?.xPct) : 50;
        const rawIy = Number.isFinite(Number(immersiveEvent.yPct ?? immersiveEvent.meta?.yPct)) ? Number(immersiveEvent.yPct ?? immersiveEvent.meta?.yPct) : 44;
        const imPlace = resolvePinEdgePlacement(rawIx, Math.max(12, rawIy - 9));
        const ix = imPlace.x;
        const iy = imPlace.y;
        const imEdgeAttrs = `data-edge-align="${imPlace.edgeAlign}" data-edge-valign="${imPlace.edgeValign}" data-view-mode="${mode}"`;
        const shortLbl = immersiveEvent.badgeLabel || immersiveEvent.title || '营地事件';
        const imId = immersiveEvent.id || immersiveEvent.eventId || '';
        const pendingSum = String(immersiveEvent.pendingAction?.summary || immersiveEvent.pendingAction?.label || immersiveEvent.chosenAction?.label || shortLbl);
        if (phase === 'opening-ready' || (phase === 'segment-ready' && !isEng)) {
            immersiveEventPinHtml = `
              <button
                type="button"
                class="igs-iso-event-bubble igs-im-event-pin"
                data-camp-action="open-immersive-event"
                data-mode="opening"
                data-event-id="${escapeHtml(imId)}"
                data-im-phase="${escapeHtml(phase)}"
                data-cold-pulse="1"
                ${imEdgeAttrs}
                style="left:${ix.toFixed(2)}%;top:${iy.toFixed(2)}%;"
                title="${escapeHtml(immersiveEvent.title || shortLbl)}"
              >
                <span class="igs-iso-event-dot" aria-hidden="true">⚡</span>
                <span class="igs-iso-event-label">${escapeHtml(shortLbl)}</span>
              </button>
            `;
        } else if (phase === 'processing' || (phase === 'generating' && isEng)) {
            immersiveEventPinHtml = `
              <div
                class="igs-iso-event-bubble igs-im-event-pin"
                data-im-phase="processing"
                data-handling="1"
                ${imEdgeAttrs}
                style="left:${ix.toFixed(2)}%;top:${iy.toFixed(2)}%;"
                title="主角正在进行：${escapeHtml(pendingSum)}"
              >
                <span class="igs-iso-event-dot" aria-hidden="true">▶</span>
                <span class="igs-iso-event-label">主角正在进行：${escapeHtml(pendingSum)}</span>
              </div>
            `;
        } else if ((phase === 'segment-ready' && isEng) || (phase === 'viewing' && isEng) || phase === 'outcome-ready') {
            immersiveEventPinHtml = `
              <button
                type="button"
                class="igs-iso-event-bubble igs-im-event-pin"
                data-camp-action="open-immersive-event"
                data-mode="${phase === 'outcome-ready' ? 'outcome' : 'continue'}"
                data-event-id="${escapeHtml(imId)}"
                data-im-phase="${escapeHtml(phase)}"
                data-cold-pulse="1"
                ${imEdgeAttrs}
                style="left:${ix.toFixed(2)}%;top:${iy.toFixed(2)}%;"
                title="「${escapeHtml(immersiveEvent.title || shortLbl)}」已就绪"
              >
                <span class="igs-iso-event-dot" aria-hidden="true">★</span>
                <span class="igs-iso-event-label">${phase === 'outcome-ready' ? `处理完毕 · ${escapeHtml(shortLbl)}` : `继续观看 · ${escapeHtml(shortLbl)}`}</span>
              </button>
            `;
        } else if (phase === 'error' || phase === 'failed') {
            immersiveEventPinHtml = `
              <button
                type="button"
                class="igs-iso-event-bubble igs-im-event-pin"
                data-camp-action="retry-immersive-event"
                data-event-id="${escapeHtml(imId)}"
                data-im-phase="${escapeHtml(phase)}"
                ${imEdgeAttrs}
                style="left:${ix.toFixed(2)}%;top:${iy.toFixed(2)}%;"
                title="${escapeHtml(immersiveEvent.lastError?.message || immersiveEvent.lastError || '现场处置中断')}"
              >
                <span class="igs-iso-event-dot" aria-hidden="true">!</span>
                <span class="igs-iso-event-label">中断 · ${escapeHtml(shortLbl)}</span>
              </button>
            `;
        } else if (phase === 'force-resolve-pending') {
            immersiveEventPinHtml = `
              <button
                type="button"
                class="igs-iso-event-bubble igs-im-event-pin"
                data-camp-action="open-immersive-event"
                data-mode="continue"
                data-event-id="${escapeHtml(imId)}"
                data-im-phase="force-resolve-pending"
                ${imEdgeAttrs}
                style="left:${ix.toFixed(2)}%;top:${iy.toFixed(2)}%;"
                title="${escapeHtml(immersiveEvent.forceResolveDiagnostic?.message || '已达段数上限，请结案')}"
              >
                <span class="igs-iso-event-dot" aria-hidden="true">⚠</span>
                <span class="igs-iso-event-label">待结案 · ${escapeHtml(shortLbl)}</span>
              </button>
            `;
        }
    }

    // 布防图纸（Desk 模式）专属红蓝铅笔威胁批注（零 SVG，手绘印章风）
    let deskThreatOverlayHtml = '';
    if (isDesk && threatHud) {
        const deployedCount = (threatHud.deployedPreps || []).length;
        deskThreatOverlayHtml = `
          <button
            type="button"
            class="igs-desk-threat-stamp"
            data-camp-action="open-desk-threat"
            data-intel-stage="${threatHud.intelStage || 0}"
            data-urgency="${escapeHtml(threatHud.urgencyTier || 'normal')}"
            title="${escapeHtml(threatHud.displayTitle)}"
          >
            <span class="igs-desk-stamp-mark">${escapeHtml(threatHud.deskMarkerLabel || '?')}</span>
            <span class="igs-desk-stamp-copy">
              <strong>${escapeHtml(threatHud.displayTitle)}</strong>
              <em>情报 ${threatHud.intelLevel}/${threatHud.maxIntel}${deployedCount > 0 ? ` · 已部署 ${deployedCount}` : ''}</em>
            </span>
          </button>
        `;
    }

    const allEventBubblesHtml = `${immersiveEventPinHtml}${eventBubblesHtml}`;

    // 活跃跨区调查链所在的目标分区集合（用于在路标与分区栏点亮克制的琥珀菱形标，无解释性长文）
    const questTargetZoneIds = new Set(
        (Array.isArray(activeQuests) ? activeQuests : []).map((q) => q?.targetZoneId).filter(Boolean),
    );
    const zoneList = Array.isArray(unlockedZones) && unlockedZones.length
        ? unlockedZones
        : [{ id: zoneId, name: activeZone?.name || '据点内院', shortName: activeZone?.shortName || '内院' }];

    const zoneTabsHtml = zoneList.length > 1 || (isDesk && Array.isArray(expandableFrontiers) && expandableFrontiers.length > 0)
        ? `
          <div class="igs-zone-switcher" role="group" aria-label="营地连通分区">
            ${zoneList.map((z) => {
                const active = z.id === zoneId;
                const hasCue = questTargetZoneIds.has(z.id);
                return `
                  <button
                    type="button"
                    class="igs-zone-tab-pill"
                    data-camp-action="switch-zone"
                    data-zone-id="${escapeHtml(z.id)}"
                    data-active="${active ? '1' : '0'}"
                    data-has-clue="${hasCue ? '1' : '0'}"
                    title="${escapeHtml(z.name || z.shortName)}"
                  >${hasCue ? '<span class="igs-zone-clue-dot" aria-hidden="true"></span>' : ''}${escapeHtml(z.shortName || z.name)}</button>
                `;
            }).join('')}
            ${isDesk && Array.isArray(expandableFrontiers) && expandableFrontiers.length > 0
                ? `<button type="button" class="igs-zone-tab-pill igs-zone-expand-pill" data-camp-action="open-drawer" data-drawer="zones" title="拓疆开辟新连通分区">拓疆</button>`
                : ''}
          </div>
        `
        : '';

    // 油画实景边缘手绘木牌路标（点击后主角走到路口平滑切区；荒原口北端直通外部出征）
    const portalSignsHtml = isDesk
        ? ''
        : (Array.isArray(portals) ? portals : [])
            .filter((p) => p && p.unlocked)
            .map((p) => {
                const hasCue = questTargetZoneIds.has(p.toZoneId)
                    || (p.isExternal && (Array.isArray(activeQuests) ? activeQuests : []).some((q) => q.status === 'expedition_unlocked'));
                const portalPlace = resolvePinEdgePlacement(p.x, p.y, {
                    minX: 4,
                    maxX: 96,
                    minY: 8,
                    maxY: 92,
                    leftThreshold: 22,
                    rightThreshold: 78,
                    topThreshold: 14,
                    bottomThreshold: 86,
                });
                return `
                  <button
                    type="button"
                    class="igs-zone-portal-sign"
                    data-camp-action="walk-portal"
                    data-to-zone="${escapeHtml(p.toZoneId)}"
                    data-is-external="${p.isExternal ? '1' : '0'}"
                    data-portal-edge="${escapeHtml(p.edge || 'east')}"
                    data-edge-align="${portalPlace.edgeAlign}"
                    data-edge-valign="${portalPlace.edgeValign}"
                    data-portal-x="${portalPlace.x.toFixed(1)}"
                    data-portal-y="${portalPlace.y.toFixed(1)}"
                    data-spawn-x="${Number(p.spawnX || 50).toFixed(1)}"
                    data-spawn-y="${Number(p.spawnY || 55).toFixed(1)}"
                    data-has-clue="${hasCue ? '1' : '0'}"
                    style="left:${portalPlace.x.toFixed(1)}%;top:${portalPlace.y.toFixed(1)}%;"
                    title="${escapeHtml(p.targetName || p.displayLabel)}"
                  >
                    <span class="igs-portal-arrow" aria-hidden="true">${escapeHtml(p.arrow || '→')}</span>
                    <span>${escapeHtml(p.displayLabel)}</span>
                    ${hasCue ? '<span class="igs-portal-cue" aria-hidden="true">◆</span>' : ''}
                  </button>
                `;
            })
            .join('');

    // 油画实景地面可调查物证（寻人/追猎任务链 + 活跃压境威胁的实体异常痕迹）
    const questPinsHtml = isDesk
        ? ''
        : (Array.isArray(clueMarkers) ? clueMarkers : [])
            .map((c, idx) => `
              <button
                type="button"
                class="igs-zone-clue-pin igs-clue-sparkle"
                data-sparkle-kind="quest"
                data-camp-action="inspect-clue"
                data-quest-id="${escapeHtml(c.questId)}"
                data-step-id="${escapeHtml(c.stepId)}"
                data-clue-x="${Number(c.xPct || 50).toFixed(1)}"
                data-clue-y="${Number(c.yPct || 55).toFixed(1)}"
                style="left:${Number(c.xPct || 50).toFixed(1)}%;top:${Number(c.yPct || 55).toFixed(1)}%;--igs-sparkle-delay:${((idx * 0.65) % 2.4).toFixed(2)}s;"
                aria-label="可疑微光 · ${escapeHtml(c.markerLabel)}"
                title="地面似乎有东西反光…"
              >
                <span class="igs-sparkle-star" aria-hidden="true">
                  <span class="igs-sparkle-core"></span>
                  <span class="igs-sparkle-ray igs-sparkle-ray-h"></span>
                  <span class="igs-sparkle-ray igs-sparkle-ray-v"></span>
                </span>
              </button>
            `)
            .join('');
    const threatTracePinsHtml = isDesk || !threatHud
        ? ''
        : (Array.isArray(threatTraces) ? threatTraces : [])
            .map((tr, idx) => `
              <button
                type="button"
                class="igs-zone-clue-pin igs-threat-trace-pin igs-clue-sparkle"
                data-sparkle-kind="threat"
                data-camp-action="inspect-threat-trace"
                data-threat-id="${escapeHtml(tr.threatId)}"
                data-trace-id="${escapeHtml(tr.traceId)}"
                data-clue-key="${escapeHtml(tr.clueKey)}"
                data-trace-label="${escapeHtml(tr.label)}"
                data-trace-source="${escapeHtml(tr.sourceName)}"
                data-trace-text="${escapeHtml(tr.clueText)}"
                data-clue-x="${Number(tr.xPct || 44).toFixed(1)}"
                data-clue-y="${Number(tr.yPct || 58).toFixed(1)}"
                style="left:${Number(tr.xPct || 44).toFixed(1)}%;top:${Number(tr.yPct || 58).toFixed(1)}%;--igs-sparkle-delay:${(((idx + 1) * 0.85) % 2.6).toFixed(2)}s;"
                aria-label="可疑微光 · ${escapeHtml(tr.label)}"
                title="隐约有些反常的痕迹…"
              >
                <span class="igs-sparkle-star" aria-hidden="true">
                  <span class="igs-sparkle-core"></span>
                  <span class="igs-sparkle-ray igs-sparkle-ray-h"></span>
                  <span class="igs-sparkle-ray igs-sparkle-ray-v"></span>
                </span>
              </button>
            `)
            .join('');
    const cluePinsHtml = `${questPinsHtml}${threatTracePinsHtml}`;

    // 农牧分区专属菜畦与畜棚交互节点（油画实景 45° 厚涂油画透明立牌 × 布防图纸炭笔透明草图；旧档坐标自动拉宽防遮挡）
    let homesteadLayerHtml = '';
    if (homesteadData && (homesteadData.beds?.length || homesteadData.pens?.length)) {
        const resolveHsCoords = (item, kind, idx) => {
            const rx = Number(item?.xPct);
            const ry = Number(item?.yPct);
            if (kind === 'bed') {
                const slots = [
                    { x: 28, y: 55 },
                    { x: 47, y: 56 },
                    { x: 67, y: 55 },
                ];
                if (idx < slots.length && (!Number.isFinite(rx) || ry === 58)) return slots[idx];
                return { x: Number.isFinite(rx) ? rx : 47, y: Number.isFinite(ry) ? ry : 56 };
            }
            const penSlots = [
                { x: 47, y: 29 },
                { x: 37, y: 74 },
            ];
            if (idx < penSlots.length && (!Number.isFinite(rx) || ry === 33 || ry === 37 || ry === 72 || ry === 76)) return penSlots[idx];
            return { x: Number.isFinite(rx) ? rx : 50, y: Number.isFinite(ry) ? ry : 40 };
        };
        const bedNodes = (homesteadData.beds || []).map((bed, idx) => {
            const def = bed.cropId ? getCropDef(bed.cropId) : null;
            const pct = def ? Math.min(100, Math.round(((Number(bed.progressSlots) || 0) / Math.max(1, def.growSlots)) * 100)) : 0;
            const ripe = Boolean(def && pct >= 100);
            const dry = Boolean(def && (Number(bed.moisture) || 0) < 35);
            const title = def ? def.name : bed.label;
            const sub = isDesk
                ? (bed.tarpCovered ? '防酸棚 · 护妥' : (def ? '无棚布 · 易损' : '空畦'))
                : (ripe ? '成熟可收' : (def ? `${pct}%${dry ? ' · 缺水' : ''}${bed.tarpCovered ? ' · 棚' : ''}` : '空畦 · 播种'));
            const artUrl = getHomesteadArtUrl('bed', bed, mode);
            const pipStatus = ripe ? 'run' : (dry ? 'idle' : (def ? 'build' : 'empty'));
            const pos = resolveHsCoords(bed, 'bed', idx);
            return `
              <button
                type="button"
                class="igs-homestead-node"
                data-hs-kind="bed"
                data-hs-id="${escapeHtml(bed.id)}"
                data-hs-x="${pos.x.toFixed(1)}"
                data-hs-y="${pos.y.toFixed(1)}"
                data-camp-action="open-homestead-item"
                data-ripe="${ripe ? '1' : '0'}"
                data-stage="${!def ? 'empty' : (ripe ? 'ripe' : (pct < 20 ? 'seed' : 'growing'))}"
                data-warn="${dry || (!bed.tarpCovered && def && isDesk) ? '1' : '0'}"
                data-view-mode="${mode}"
                style="left:${pos.x.toFixed(1)}%;top:${pos.y.toFixed(1)}%;z-index:${Math.round(12 + pos.y)};"
                title="${escapeHtml(`${bed.label} · ${title}`)}"
              >
                <span class="igs-hs-sprite-wrap">
                  <img class="igs-camp-art-img igs-hs-sprite ${isDesk ? 'igs-desk-sketch-img' : ''}" src="${escapeHtml(artUrl)}" width="136" height="136" alt="${escapeHtml(title)}" decoding="async" draggable="false">
                  <span class="igs-oil-pip igs-hs-pip" data-status="${pipStatus}" aria-hidden="true"></span>
                </span>
                <span class="igs-hs-plate">
                  <span class="igs-hs-title">${escapeHtml(title)}</span>
                  <span class="igs-hs-meta">${escapeHtml(sub)}</span>
                  ${def ? `<span class="igs-hs-bar"><span style="width:${pct}%"></span></span>` : ''}
                </span>
              </button>
            `;
        }).join('');
        const penNodes = (homesteadData.pens || []).map((pen, idx) => {
            const def = pen.speciesId ? getLivestockDef(pen.speciesId) : null;
            const hasStock = Boolean(def && (Number(pen.count) || 0) > 0);
            const title = hasStock ? `${def.name} ×${pen.count}` : pen.label;
            const sub = isDesk
                ? (pen.guarded ? '防狼刺栅 · 护妥' : (hasStock ? '未加固 · 易遭夜袭' : '空栏'))
                : (pen.readyHarvest ? '畜产可收' : (pen.sick ? '疫病 · 急需清粪' : (hasStock ? `${pen.fed ? '已喂' : '待喂'} · 洁 ${pen.hygiene}%` : '空栏 · 引种')));
            const artUrl = getHomesteadArtUrl('pen', pen, mode);
            const pipStatus = pen.readyHarvest ? 'run' : (pen.sick || (hasStock && !pen.fed) ? 'idle' : (hasStock ? 'build' : 'empty'));
            const pos = resolveHsCoords(pen, 'pen', idx);
            return `
              <button
                type="button"
                class="igs-homestead-node"
                data-hs-kind="pen"
                data-plate-pos="${pos.y < 42 ? 'top' : 'bottom'}"
                data-hs-id="${escapeHtml(pen.id)}"
                data-hs-x="${pos.x.toFixed(1)}"
                data-hs-y="${pos.y.toFixed(1)}"
                data-camp-action="open-homestead-item"
                data-ripe="${pen.readyHarvest ? '1' : '0'}"
                data-warn="${pen.sick || (!pen.guarded && hasStock && isDesk) || (hasStock && !pen.fed && !isDesk) ? '1' : '0'}"
                data-view-mode="${mode}"
                style="left:${pos.x.toFixed(1)}%;top:${pos.y.toFixed(1)}%;z-index:${Math.round(12 + pos.y)};"
                title="${escapeHtml(`${pen.label} · ${title}`)}"
              >
                <span class="igs-hs-sprite-wrap">
                  <img class="igs-camp-art-img igs-hs-sprite ${isDesk ? 'igs-desk-sketch-img' : ''}" src="${escapeHtml(artUrl)}" width="144" height="144" alt="${escapeHtml(title)}" decoding="async" draggable="false">
                  <span class="igs-oil-pip igs-hs-pip" data-status="${pipStatus}" aria-hidden="true"></span>
                </span>
                <span class="igs-hs-plate">
                  <span class="igs-hs-title">${escapeHtml(title)}</span>
                  <span class="igs-hs-meta">${escapeHtml(sub)}</span>
                </span>
              </button>
            `;
        }).join('');
        homesteadLayerHtml = `<div class="igs-homestead-layer" data-view-mode="${mode}">${bedNodes}${penNodes}</div>`;
    }

    // 极简跨区调查纸条（零解释性文案，点击直查已得线索或直奔外部搜救）
    const primaryQuest = Array.isArray(activeQuests) && activeQuests.length ? activeQuests[0] : null;
    let questCaseStripHtml = '';
    if (primaryQuest) {
        const isRescueReady = primaryQuest.status === 'expedition_unlocked';
        const runningQuestExp = isRescueReady && Array.isArray(activeExpeditions)
            ? activeExpeditions.find((e) => e && e.status === 'active' && (e.destId === primaryQuest.expeditionDest?.id || (primaryQuest.id && e.questId === primaryQuest.id)))
            : null;
        const targetZoneName = (zoneList.find((z) => z.id === primaryQuest.targetZoneId)?.shortName) || '';
        const statusText = isRescueReady
            ? `${primaryQuest.expeditionDest?.name || '外部目标'}已锁定`
            : `${primaryQuest.doneCount}/${primaryQuest.totalSteps}${targetZoneName ? ` · ${targetZoneName}` : ''}`;
        questCaseStripHtml = `
          <div class="igs-quest-case-strip" data-rescue-ready="${isRescueReady ? '1' : '0'}">
            <button type="button" class="igs-quest-case-main" data-camp-action="open-drawer" data-drawer="quests">
              <span class="igs-quest-case-badge">${isRescueReady ? '搜救' : escapeHtml(primaryQuest.shortLabel || '调查')}</span>
              <span class="igs-quest-case-title">${escapeHtml(primaryQuest.title)}</span>
              <span class="igs-quest-case-meta">${escapeHtml(statusText)}</span>
            </button>
            ${isRescueReady
                ? (runningQuestExp
                    ? `<button type="button" class="igs-quest-case-go" data-camp-action="command-expedition" data-exp-id="${escapeHtml(runningQuestExp.expId)}">进现场</button>`
                    : `<button type="button" class="igs-quest-case-go" data-camp-action="switch-tab" data-tab="expedition">出征</button>`)
                : ''}
          </div>
        `;
    }

    const threatActionLabels = threatHud ? (threatHud.actionLabels || getThreatActionLabels(threatHud)) : null;
    const threatStripBtnLabel = threatHud?.arrived
        ? (threatActionLabels?.stripLabel || '遭遇')
        : (threatHud?.actionLabel || '应对');
    const threatStripHtml = threatHud
        ? `
          <div class="igs-threat-strip" data-camp-threat-strip="1" data-urgency="${escapeHtml(threatHud.urgencyTier || 'normal')}" data-intel-stage="${threatHud.intelStage || 0}">
            <div class="igs-threat-strip-main">
              <span class="igs-threat-badge">${threatHud.arrived ? '压境' : '预警'}</span>
              <span class="igs-threat-title">${escapeHtml(threatHud.displayTitle)}</span>
              <span class="igs-threat-countdown" data-live-threat-countdown="1">${threatHud.arrived ? '已抵达' : `${escapeHtml(threatHud.timing.gameText)} · 剩余：${escapeHtml(threatHud.timing.realText)}`}</span>
              <span class="igs-threat-intel-pill">${threatHud.intelLevel}/${threatHud.maxIntel}</span>
            </div>
            <div class="igs-threat-strip-sub">
              <span class="igs-threat-omen" title="${escapeHtml(threatHud.displaySubtitle)}">${escapeHtml(threatHud.displaySubtitle)}</span>
              <button type="button" class="igs-threat-action-btn" data-camp-action="open-desk-threat">${escapeHtml(threatStripBtnLabel)}</button>
            </div>
          </div>
        `
        : '';

    const rtBadgeHtml = realtimeInfo && realtimeInfo.active
        ? `<span class="igs-legend-sep" aria-hidden="true"></span><span class="igs-rt-pill" data-live-rt-pill="1" data-running="1" title="存在进行中的工程/作业时，现实时间会同步推动游戏时钟与每日补给消耗；全部完工后自动停表">现实推进中 · 作业 ${realtimeInfo.runningCount}</span>`
        : `<span class="igs-rt-pill" data-live-rt-pill="1" data-running="0" style="display:none;"></span>`;

    const questPillHtml = !threatStripHtml && !questCaseStripHtml && quest && quest.title
        ? `
          <div class="igs-camp-quest-strip">
            <span class="igs-camp-tag" data-tone="accent">${escapeHtml(quest.tag || '目标')}</span>
            <span>${escapeHtml(quest.title)}</span>
          </div>
        `
        : '';

    const zoneSpecBadgeHtml = isDesk && zoneSpec && zoneSpec.tier > 0
        ? `<span class="igs-legend-sep" aria-hidden="true"></span><span class="igs-biome-badge igs-zone-spec-pill" data-zone-spec-tier="${zoneSpec.tier}" title="分区特化光环已激活">★ ${escapeHtml(zoneSpec.label)}</span>`
        : '';

    const heatmapSwitchHtml = `
      <div class="igs-camp-heatmap-switch" data-camp-heatmap-bar="1" role="group" aria-label="地图热力层">
        <button type="button" class="igs-camp-heatmap-pill" data-camp-action="switch-heatmap" data-heatmap="none" data-active="${activeHeatmap === 'none' ? '1' : '0'}">实景</button>
        <button type="button" class="igs-camp-heatmap-pill" data-camp-action="switch-heatmap" data-heatmap="power" data-active="${activeHeatmap === 'power' ? '1' : '0'}">电网</button>
        <button type="button" class="igs-camp-heatmap-pill" data-camp-action="switch-heatmap" data-heatmap="thermal" data-active="${activeHeatmap === 'thermal' ? '1' : '0'}">热网</button>
        <button type="button" class="igs-camp-heatmap-pill" data-camp-action="switch-heatmap" data-heatmap="adjacency" data-active="${activeHeatmap === 'adjacency' ? '1' : '0'}">邻接</button>
      </div>
    `;

    const deskLegendHtml = isDesk
        ? `
          <div class="igs-camp-map-legend">
            ${heatmapSwitchHtml}
            <span class="igs-legend-sep" aria-hidden="true"></span>
            <span class="igs-legend-item"><strong>R0–R${unlockedRing}</strong></span>
            <span class="igs-legend-sep" aria-hidden="true"></span>
            <span class="igs-legend-item">运转 <strong>${runningCount}</strong></span>
            <span class="igs-legend-sep" aria-hidden="true"></span>
            <span class="igs-legend-item">围墙 <strong>Lv.${camp?.wallLevel || 0}</strong></span>
            ${zoneSpecBadgeHtml}
            ${rtBadgeHtml}
          </div>
        `
        : '';

    const engagedStatusBarHtml = renderImmersiveEventStatusBarHtml(engagedImmersiveEvent);
    const rightHudHtml = `${engagedStatusBarHtml || ''}${urgentAlertHtml || ''}${expHudCards || ''}`;

    return `
      <div class="igs-camp-map-backdrop" data-view-mode="${mode}" data-zone-biome="${escapeHtml(zoneBiome)}"${isInitialCampZone && initialTerrain ? ` data-initial-terrain="${escapeHtml(initialTerrain.terrainId || '')}"` : ''} style="background-image:url('${escapeHtml(terrainUrl)}')" aria-hidden="true"></div>
      <div class="igs-camp-map-hud-row" data-camp-map-hud-row="1">
        <div class="igs-camp-map-hud-top">
          ${deskLegendHtml}
          ${zoneTabsHtml}
        </div>
        <div class="igs-camp-objectives">
          ${objectivesHtml}
          ${threatStripHtml}
          ${questCaseStripHtml}
          ${objectivesHtml ? '' : questPillHtml}
        </div>
        ${rightHudHtml ? `<div class="igs-iso-exp-hud" data-camp-exp-hud="1">${rightHudHtml}</div>` : ''}
      </div>
      <div class="igs-camp-map-scroller" data-camp-map-scroller="1">
        <div
          class="igs-camp-ring-stage igs-camp-iso-stage igs-camp-painterly-stage"
          data-camp-ring-stage
          data-camp-walk-surface="${isDesk ? '0' : '1'}"
          data-view-mode="${mode}"
          data-zone-id="${escapeHtml(zoneId)}"
          data-zone-biome="${escapeHtml(zoneBiome)}"
          ${isInitialCampZone && initialTerrain ? `data-initial-terrain="${escapeHtml(initialTerrain.terrainId || '')}"` : ''}
          data-time-phase="${timePhase}"
          data-cam-3d="0"
        >
          <img class="igs-camp-terrain-bg" src="${escapeHtml(terrainUrl)}" alt="" decoding="sync" draggable="false">
          <div class="igs-iso-atmosphere igs-painterly-atmosphere" aria-hidden="true"></div>
          ${outerLockedOverlay}
          <div class="igs-walk-ripple-layer" data-walk-ripple-layer aria-hidden="true"></div>
          ${homesteadLayerHtml}
          <div class="igs-iso-buildings-layer">${nodes}</div>
          ${deskThreatOverlayHtml}
          ${roamerNodes ? `<div class="igs-iso-roaming-layer" data-camp-roaming-layer>${roamerNodes}</div>` : ''}
          ${portalSignsHtml ? `<div class="igs-zone-portals-layer">${portalSignsHtml}</div>` : ''}
          ${cluePinsHtml ? `<div class="igs-zone-clues-layer">${cluePinsHtml}</div>` : ''}
          ${allEventBubblesHtml ? `<div class="igs-iso-events-layer" data-camp-events-layer data-view-mode="${mode}">${allEventBubblesHtml}</div>` : ''}
        </div>
      </div>
    `;
}
