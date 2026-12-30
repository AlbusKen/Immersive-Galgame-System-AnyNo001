// 营地 2.5D 闲逛幸存者漫游与轻量互动控制器：
// - 未派驻岗位的在营成员与已结识暂居者沿着等距营地土路平滑走动；
// - 当两个角色靠近或漫步经过已派驻建筑时，自动驻足冒泡展开微对话；
// - 通过轻量化 DOM transform/坐标微更新运行，绝不重刷整个地图节点，卸载/关闭时彻底清理计时器。

import { activeSquadIds, isDetained } from '../../survival/camp-intrigue-engine.js';
import { buildAmbientChatter } from '../../survival/camp-interaction.js';
import { assignRoamerZoneId } from '../../survival/zone-map-engine.js';

export function pickDynamicPairLines(pool, a, b, seed = 0, camp = {}, clock = null) {
    const matched = (Array.isArray(pool?.pairs) ? pool.pairs : []).filter(p => p && (
        (p.a === a.id && p.b === b.id) || (p.a === b.id && p.b === a.id)
    ));
    if (!matched.length) return buildAmbientChatter({ speaker: a, listener: b, camp, clock, seed });
    const pick = matched[Math.abs(Math.floor(seed)) % matched.length];
    return pick.a === a.id ? { speakerText: pick.lineA, listenerText: pick.lineB }
        : { speakerText: pick.lineB, listenerText: pick.lineA };
}

// 对应油画刮刀旧砖窑庭院与指挥桌手绘布防图共同的内圈泥泞步道漫游路标（百分比坐标）
const ISO_WALK_WAYPOINTS = Object.freeze([
    { id: 'plaza-s', x: 50, y: 60 },
    { id: 'plaza-e', x: 61, y: 50 },
    { id: 'plaza-w', x: 40, y: 50 },
    { id: 'plaza-n', x: 52, y: 41 },
    { id: 'gate-road', x: 63, y: 40 },
    { id: 'path-nw', x: 41, y: 42 },
    { id: 'path-se', x: 59, y: 58 },
    { id: 'path-sw', x: 42, y: 58 },
    { id: 'kiln-front', x: 37, y: 46 },
    { id: 'south-yard', x: 53, y: 63 },
]);

function hashText(text) {
    let h = 2166136261 >>> 0;
    const str = String(text ?? '');
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function dist(a, b) {
    return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

export function collectActiveExpeditionMemberIds(expeditions) {
    return activeSquadIds({ expeditions });
}

export function getLeadStation(camp) {
    const post = camp?.assignments?.lead;
    const lots = camp?.lots || {};
    if (post?.startsWith('build:')) {
        const lotId = post.slice(6);
        if (lotId) return { lotId, buildingId: lots[lotId]?.project?.buildingId, label: '施工' };
    }
    if (post && lots[post]?.building) return { lotId: post, buildingId: lots[post].building.buildingId, label: '值守' };
    for (const lot of Object.values(lots)) {
        if (lot.project?.status === 'building' && lot.project.workers?.includes('lead')) {
            return { lotId: lot.id, buildingId: lot.project.buildingId, label: '施工' };
        }
    }
    return null;
}

export function collectRoamingSurvivors({ camp, survivors, expeditions = null } = {}) {
    const assignments = camp?.assignments || {};
    const byId = survivors?.byId || {};
    const outOnExp = collectActiveExpeditionMemberIds(expeditions);
    const out = [];
    for (const surv of Object.values(byId)) {
        if (!surv || !surv.id) continue;
        if (surv.status !== 'member' && surv.status !== 'wild') continue;
        if (isDetained(camp, surv.id) || (surv.status === 'wild' && surv.expelledCount)) continue;
        if (surv.id === 'lead' ? getLeadStation(camp) : assignments[surv.id]) continue;
        if (outOnExp.has(surv.id)) continue; // 正在外出探险的小人离开营地
        out.push(surv);
    }
    out.sort((a, b) => {
        if (a.id === 'lead') return 1;
        if (b.id === 'lead') return -1;
        return String(a.id).localeCompare(String(b.id));
    });
    return out;
}

export function createCampRoamingController({ tickMs = 170 } = {}) {
    const actors = new Map(); // id -> { id, name, status, roleTitle, x, y, targetX, targetY, facing, state, phase, pauseTicks, bubble, bubbleTicks, seed }
    let stationAnchors = new Map(); // survivorId -> { x, y, lotId, lotLabel, name }
    let activeTimers = new Set();
    let lastCamp = null;
    let lastClock = null;
    let stageEl = null;
    let timer = null;
    let globalTick = 0;
    let currentZoneId = 'kiln_yard';
    let currentWaypoints = ISO_WALK_WAYPOINTS;
    let currentWalkBounds = { minX: 16, maxX: 84, minY: 26, maxY: 80 };
    let pendingLeadArriveCb = null;
    let dynamicChatterPool = null; // { solo: { [id]: string[] }, pairs: [{ a, b, lineA, lineB }] }
    const lastSpokenByActor = new Map();

    function setChatterPool(pool) {
        if (pool && typeof pool === 'object') {
            dynamicChatterPool = pool;
        }
    }

    function pickDynamicSoloLine(actor, seed) {
        const pool = dynamicChatterPool?.solo;
        const list = Array.isArray(pool?.[actor?.id]) && pool[actor.id].length
            ? pool[actor.id]
            : null;
        if (list) {
            const last = lastSpokenByActor.get(actor.id) || '';
            const candidates = list.length > 1 ? list.filter((x) => x !== last) : list;
            const chosen = candidates[Math.abs(Math.floor(seed)) % candidates.length] || list[0];
            lastSpokenByActor.set(actor.id, chosen);
            return chosen;
        }
        const msg = buildAmbientChatter({ speaker: actor, camp: lastCamp || {}, clock: lastClock, seed });
        return msg.speakerText;
    }


    function clampLeadPos(x, y, ignoreBounds = false) {
        if (ignoreBounds) {
            return {
                x: Math.max(8, Math.min(92, Number(x) || 50)),
                y: Math.max(14, Math.min(89, Number(y) || 55)),
            };
        }
        return {
            x: Math.max(currentWalkBounds.minX, Math.min(currentWalkBounds.maxX, Number(x) || 50)),
            y: Math.max(currentWalkBounds.minY, Math.min(currentWalkBounds.maxY, Number(y) || 55)),
        };
    }

    function scheduleOneShot(fn, ms) {
        const id = setTimeout(() => {
            activeTimers.delete(id);
            fn();
        }, ms);
        id?.unref?.();
        activeTimers.add(id);
        return id;
    }

    function pickWaypoint(seed, excludeNear = null) {
        const list = Array.isArray(currentWaypoints) && currentWaypoints.length ? currentWaypoints : ISO_WALK_WAYPOINTS;
        const len = list.length;
        for (let offset = 0; offset < len; offset += 1) {
            const wp = list[(Math.abs(seed) + offset) % len];
            if (!excludeNear || dist(wp, excludeNear) > 12) return wp;
        }
        return list[0];
    }

    // 切换当前观察/行动的营地分区：清理旧区 NPC，并在目标入口处安置可控主角棋子
    function setZone({ zoneId = 'kiln_yard', waypoints = null, walkBounds = null, spawnX = 50, spawnY = 58 } = {}) {
        const nextZone = String(zoneId || 'kiln_yard');
        const changed = nextZone !== currentZoneId;
        currentZoneId = nextZone;
        if (Array.isArray(waypoints) && waypoints.length) currentWaypoints = waypoints;
        if (walkBounds && Number.isFinite(walkBounds.minX)) currentWalkBounds = { ...walkBounds };
        if (changed) {
            pendingLeadArriveCb = null;
            const lead = actors.get('lead');
            actors.clear();
            if (lead) {
                const clamped = clampLeadPos(spawnX, spawnY, true);
                actors.set('lead', {
                    ...lead,
                    x: clamped.x,
                    y: clamped.y,
                    targetX: clamped.x,
                    targetY: clamped.y,
                    state: 'idle',
                    phase: 'player-idle',
                    arrived: true,
                    pauseTicks: 0,
                    bubble: '',
                    bubbleTicks: 0,
                });
            }
        }
    }

    function moveLeadTo(xPct, yPct, { onArrive = null, faceX = null, bubble = '', ignoreBounds = false, arriveThreshold = 6.5 } = {}) {
        if (getLeadStation(lastCamp)) return { ok: false, reason: 'busy' };
        const lead = actors.get('lead');
        if (!lead) {
            if (typeof onArrive === 'function') onArrive();
            return { ok: false, reason: 'no-lead' };
        }
        if (['event-handle', 'rally', 'depart', 'return', 'building-use', 'interacting'].includes(lead.phase)) {
            return { ok: false, reason: 'busy' };
        }
        const dest = clampLeadPos(xPct, yPct, ignoreBounds);
        const d = Math.hypot(dest.x - lead.x, dest.y - lead.y);
        if (bubble) {
            lead.bubble = bubble;
            lead.bubbleTicks = 18;
        }
        if (d <= arriveThreshold) {
            lead.x = dest.x;
            lead.y = dest.y;
            lead.targetX = dest.x;
            lead.targetY = dest.y;
            lead.phase = 'player-idle';
            lead.state = 'idle';
            lead.arrived = true;
            if (Number.isFinite(faceX)) lead.facing = faceX >= lead.x ? 'right' : 'left';
            pendingLeadArriveCb = null;
            applyDomPositions();
            if (typeof onArrive === 'function') onArrive();
            return { ok: true, immediate: true };
        }
        lead.targetX = dest.x;
        lead.targetY = dest.y;
        lead.facing = dest.x >= lead.x ? 'right' : 'left';
        lead.phase = 'player-walk';
        lead.state = 'walking';
        lead.arrived = false;
        lead.arriveFaceX = Number.isFinite(faceX) ? faceX : null;
        lead.pauseTicks = 0;
        pendingLeadArriveCb = typeof onArrive === 'function' ? onArrive : null;
        applyDomPositions();
        return { ok: true, immediate: false };
    }

    function sync({ camp, clock = null, survivors, expeditions = null, lotCoords = new Map(), stage = null, activeZoneId = null, unlockedZones = [], questZoneMap = null } = {}) {
        lastCamp = camp || null;
        if (clock) lastClock = clock;
        if (stage) stageEl = stage;
        if (activeZoneId && activeZoneId !== currentZoneId) {
            setZone({ zoneId: activeZoneId });
        }

        // 记录当前分区内所有已派驻角色所在的建筑等距锚点
        const nextStations = new Map();
        const byId = survivors?.byId || {};
        const outOnExp = collectActiveExpeditionMemberIds(expeditions);
        const station = getLeadStation(camp);
        const posts = { ...camp?.assignments, lead: station?.lotId };
        for (const [survId, post] of Object.entries(posts)) {
            if (outOnExp.has(survId)) continue;
            const lotId = String(post || '').startsWith('build:') ? String(post).slice(6) : String(post || '');
            const coord = lotCoords.get(lotId);
            if (!coord) continue;
            nextStations.set(survId, {
                id: survId,
                name: byId[survId]?.name || survId,
                x: coord.xPct,
                y: coord.yPct,
                lotId,
                lotLabel: coord.lotLabel || lotId,
            });
        }
        stationAnchors = nextStations;

        const allRoamList = collectRoamingSurvivors({ camp, survivors, expeditions });
        // 只有空闲的主角才补入当前分区。派驻会取消尚未抵达的走近操作。
        if (station) {
            actors.delete('lead');
            pendingLeadArriveCb = null;
        } else if (!outOnExp.has('lead') && !allRoamList.some((s) => s.id === 'lead')) {
            const leadRec = byId.lead || { id: 'lead', name: '营长', status: 'member', roleTitle: '营长' };
            allRoamList.push(leadRec);
        }
        // 仅保留属于当前分区的 NPC 与空闲主角
        // 核心内院保底留住前 2 位未派驻成员/访客保持人气，第 3 位起自然分流到农牧坡/外墙带/新拓疆分区
        const nonLeadRoamers = allRoamList.filter((s) => s.id !== 'lead');
        const pinnedToKilnIds = new Set(nonLeadRoamers.slice(0, 2).map((s) => s.id));
        const roamList = allRoamList.filter((surv) => {
            if (surv.id === 'lead') return true;
            if (pinnedToKilnIds.has(surv.id) && (!questZoneMap || !questZoneMap.has(surv.id))) {
                return currentZoneId === 'kiln_yard';
            }
            const zId = assignRoamerZoneId(surv.id, unlockedZones, { camp, questZoneMap });
            return !zId || zId === currentZoneId;
        });
        const keepIds = new Set(roamList.map((s) => s.id));
        const LOCKED_PHASES = new Set(['rally', 'depart', 'return', 'event-handle', 'interacting', 'patrol', 'building-use', 'player-idle', 'player-walk']);
        for (const [existingId, actor] of Array.from(actors.entries())) {
            if (existingId === 'lead') {
                if (outOnExp.has('lead') && actor.phase !== 'rally' && actor.phase !== 'depart') {
                    actors.delete('lead');
                }
                continue;
            }
            if (LOCKED_PHASES.has(actor.phase)) {
                if (outOnExp.has(existingId) && actor.phase !== 'rally' && actor.phase !== 'depart') {
                    actors.delete(existingId);
                }
                continue;
            }
            if (outOnExp.has(existingId) || !keepIds.has(existingId)) {
                actors.delete(existingId);
            }
        }

        roamList.forEach((surv, idx) => {
            const prev = actors.get(surv.id);
            if (prev) {
                prev.name = surv.name || surv.id;
                prev.status = surv.status;
                prev.roleTitle = surv.roleTitle || '幸存者';
                if (surv.id === 'lead' && (!prev.phase || prev.phase === 'normal')) {
                    prev.phase = 'player-idle';
                    prev.state = 'idle';
                    prev.targetX = prev.x;
                    prev.targetY = prev.y;
                }
                return;
            }
            if (surv.id === 'lead') {
                const startWp = pickWaypoint(0);
                actors.set('lead', {
                    id: 'lead',
                    name: surv.name || '营长',
                    status: surv.status || 'member',
                    roleTitle: surv.roleTitle || '营长',
                    x: startWp.x,
                    y: startWp.y,
                    targetX: startWp.x,
                    targetY: startWp.y,
                    facing: 'right',
                    state: 'idle',
                    phase: 'player-idle',
                    arrived: true,
                    pauseTicks: 0,
                    bubble: '',
                    bubbleTicks: 0,
                    seed: hashText('lead'),
                    chatCooldown: 99,
                });
                return;
            }
            const h = hashText(`${surv.id}|${currentZoneId}|${idx}`);
            const wpList = Array.isArray(currentWaypoints) && currentWaypoints.length ? currentWaypoints : ISO_WALK_WAYPOINTS;
            const startWp = wpList[(h + idx * 3) % wpList.length];
            const nextWp = pickWaypoint(h + 5, startWp);
            const initText = pickDynamicSoloLine(surv, h);
            actors.set(surv.id, {
                id: surv.id,
                name: surv.name || surv.id,
                status: surv.status,
                roleTitle: surv.roleTitle || '幸存者',
                x: startWp.x + ((h % 5) - 2) * 1.1,
                y: startWp.y + (((h >> 3) % 5) - 2) * 0.9,
                targetX: nextWp.x,
                targetY: nextWp.y,
                facing: nextWp.x >= startWp.x ? 'right' : 'left',
                state: idx === 0 ? 'idle' : 'walking',
                phase: 'normal',
                pauseTicks: idx === 0 ? 5 : 0,
                bubble: idx < 1 ? initText : '',
                bubbleTicks: idx < 1 ? 14 : 0,
                seed: h,
                chatCooldown: 8,
            });
        });

        applyDomPositions();
        return getSnapshot();
    }

    function applyDomPositions() {
        if (!stageEl || typeof stageEl.querySelectorAll !== 'function') return;
        const nodes = stageEl.querySelectorAll('[data-camp-roamer-id]');
        for (const el of nodes) {
            const id = el.getAttribute('data-camp-roamer-id');
            const actor = actors.get(id);
            if (!actor) {
                // 角色已离开地图（如出征完成或调岗）：立即从 DOM 移除残留小人节点，绝不滞留场地
                el.remove();
                continue;
            }
            el.style.left = `${actor.x.toFixed(2)}%`;
            el.style.top = `${actor.y.toFixed(2)}%`;
            el.style.zIndex = String(Math.round(20 + actor.y));
            el.setAttribute('data-state', actor.state);
            el.setAttribute('data-phase', actor.phase || 'normal');
            el.setAttribute('data-arrived', actor.arrived ? '1' : '0');
            el.setAttribute('data-facing', actor.facing);
            const bubbleEl = el.querySelector('[data-roamer-bubble]');
            if (bubbleEl) {
                if (actor.bubble && actor.bubbleTicks > 0) {
                    bubbleEl.textContent = actor.bubble;
                    bubbleEl.setAttribute('data-show', '1');
                } else {
                    bubbleEl.setAttribute('data-show', '0');
                }
            }
        }
    }

    function step() {
        globalTick += 1;
        const list = Array.from(actors.values());
        if (!list.length) return;

        for (const actor of list) {
            if (actor.bubbleTicks > 0) actor.bubbleTicks -= 1;
            if (actor.chatCooldown > 0) actor.chatCooldown -= 1;

            // 玩家自由点击控制的主角棋子：原地待命不乱跑，点击地面/路标/物证后快速平滑走过去并触发回调
            if (actor.phase === 'player-idle') {
                actor.state = 'idle';
                continue;
            }
            if (actor.phase === 'player-walk') {
                const dx = actor.targetX - actor.x;
                const dy = actor.targetY - actor.y;
                const d = Math.hypot(dx, dy);
                const speed = 4.6;
                if (d <= speed) {
                    actor.x = actor.targetX;
                    actor.y = actor.targetY;
                    actor.phase = 'player-idle';
                    actor.state = 'idle';
                    actor.arrived = true;
                    if (Number.isFinite(actor.arriveFaceX)) {
                        actor.facing = actor.arriveFaceX >= actor.x ? 'right' : 'left';
                    }
                    const cb = pendingLeadArriveCb;
                    pendingLeadArriveCb = null;
                    if (typeof cb === 'function') {
                        scheduleOneShot(() => cb(), 30);
                    }
                } else {
                    actor.state = 'walking';
                    actor.x += (dx / d) * speed;
                    actor.y += (dy / d) * speed;
                    actor.facing = dx >= 0 ? 'right' : 'left';
                }
                continue;
            }

            // 集结 / 离开 / 归队 / 事件处置 / 深入交谈 / 巡视 / 设施使用采用专属加速寻路，抵达后原地保持，绝不乱晃
            if (
                actor.phase === 'rally'
                || actor.phase === 'depart'
                || actor.phase === 'return'
                || actor.phase === 'event-handle'
                || actor.phase === 'interacting'
                || actor.phase === 'patrol'
                || actor.phase === 'building-use'
            ) {
                const dx = actor.targetX - actor.x;
                const dy = actor.targetY - actor.y;
                const d = Math.hypot(dx, dy);
                const speed = actor.phase === 'depart' ? 4.4 : 4.1;
                if (d <= speed) {
                    actor.x = actor.targetX;
                    actor.y = actor.targetY;
                    if (!actor.arrived) {
                        actor.arrived = true;
                        if (actor.arriveBubble) {
                            actor.bubble = actor.arriveBubble;
                            actor.bubbleTicks = Math.max(actor.bubbleTicks, 999);
                        }
                        if (Number.isFinite(actor.arriveFaceX)) {
                            actor.facing = actor.arriveFaceX >= actor.x ? 'right' : 'left';
                        }
                    }
                    actor.state = actor.phase === 'interacting'
                        ? 'chatting'
                        : (actor.phase === 'depart' || actor.phase === 'return' ? 'walking' : 'idle');
                } else {
                    actor.arrived = false;
                    actor.state = 'walking';
                    actor.x += (dx / d) * speed;
                    actor.y += (dy / d) * speed;
                    actor.facing = dx >= 0 ? 'right' : 'left';
                }
                continue;
            }

            if (actor.pauseTicks > 0) {
                actor.pauseTicks -= 1;
                if (actor.pauseTicks === 0) {
                    actor.state = 'walking';
                    actor.seed = (actor.seed * 1664525 + 1013904223) >>> 0;
                    const wp = pickWaypoint(actor.seed + globalTick, actor);
                    actor.targetX = wp.x + ((actor.seed % 7) - 3) * 0.8;
                    actor.targetY = wp.y + (((actor.seed >> 4) % 7) - 3) * 0.7;
                }
                continue;
            }

            const dx = actor.targetX - actor.x;
            const dy = actor.targetY - actor.y;
            const d = Math.hypot(dx, dy);
            const speed = 1.15; // 百分比/tick（约 5%/秒，闲庭信步感）
            if (d <= speed) {
                actor.x = actor.targetX;
                actor.y = actor.targetY;
                actor.state = 'idle';
                actor.pauseTicks = 8 + (actor.seed % 10);
                if (actor.chatCooldown === 0 && (actor.seed + globalTick) % 5 === 0) {
                    actor.bubble = pickDynamicSoloLine(actor, actor.seed + globalTick);
                    actor.bubbleTicks = 16;
                    actor.chatCooldown = 22;
                }
            } else {
                actor.state = 'walking';
                actor.x += (dx / d) * speed;
                actor.y += (dy / d) * speed;
                actor.facing = dx >= 0 ? 'right' : 'left';
            }
        }

        // 检测普通闲逛角色彼此相遇：停下互相冒泡打招呼
        const normalList = list.filter((a) => !a.phase || a.phase === 'normal');
        for (let i = 0; i < normalList.length; i += 1) {
            const a = normalList[i];
            if (a.chatCooldown > 0) continue;
            for (let j = i + 1; j < normalList.length; j += 1) {
                const b = normalList[j];
                if (b.chatCooldown > 0) continue;
                if (dist(a, b) <= 13) {
                    const pair = pickDynamicPairLines(dynamicChatterPool, a, b, globalTick + i * 7 + j, lastCamp, lastClock);
                    a.state = 'chatting';
                    b.state = 'chatting';
                    a.pauseTicks = 14;
                    b.pauseTicks = 14;
                    a.facing = b.x >= a.x ? 'right' : 'left';
                    b.facing = a.x >= b.x ? 'right' : 'left';
                    a.bubble = pair.speakerText;
                    b.bubble = pair.listenerText;
                    a.bubbleTicks = 16;
                    b.bubbleTicks = 16;
                    a.chatCooldown = 36;
                    b.chatCooldown = 36;
                    break;
                }
            }
        }

        applyDomPositions();
    }

    // 播放探险小人「集结 -> 离开」两段式动画（约 2.5 秒），动画完毕后小人正式离开地图
    function playDepartureSequence({
        memberIds = [],
        survivorsById = {},
        destName = '废土',
        rallyMs = 1200,
        departMs = 1300,
        onPhaseChange = null,
        onComplete = null,
    } = {}) {
        const ids = Array.from(new Set((Array.isArray(memberIds) ? memberIds : []).filter(Boolean)));
        if (!ids.length) {
            if (typeof onComplete === 'function') onComplete();
            return;
        }
        const spread = Math.max(1, ids.length);
        ids.forEach((id, idx) => {
            const surv = survivorsById[id] || { id, name: id === 'lead' ? '主角' : id, status: 'member', roleTitle: '队员' };
            const prev = actors.get(id);
            const st = stationAnchors.get(id);
            const startX = prev?.x ?? st?.x ?? (46 + idx * 4);
            const startY = prev?.y ?? st?.y ?? 48;
            const rallyX = 46 + (idx - (spread - 1) / 2) * 6;
            const rallyY = 72 + (idx % 2) * 3;
            actors.set(id, {
                id,
                name: surv.name || id,
                status: surv.status || 'member',
                roleTitle: surv.roleTitle || '队员',
                x: startX,
                y: startY,
                targetX: rallyX,
                targetY: rallyY,
                facing: rallyX >= startX ? 'right' : 'left',
                state: 'walking',
                phase: 'rally',
                pauseTicks: 0,
                bubble: idx === 0 ? `集结！目标：${destName}` : '装备就绪！',
                bubbleTicks: 30,
                seed: hashText(`${id}|rally`),
                chatCooldown: 99,
            });
        });
        applyDomPositions();
        if (typeof onPhaseChange === 'function') onPhaseChange('rally');

        scheduleOneShot(() => {
            ids.forEach((id, idx) => {
                const actor = actors.get(id);
                if (!actor || actor.phase !== 'rally') return;
                actor.phase = 'depart';
                actor.state = 'walking';
                actor.targetX = 34 + idx * 4;
                actor.targetY = 98;
                actor.bubble = idx === 0 ? '出发！' : '跟上！';
                actor.bubbleTicks = 20;
            });
            applyDomPositions();
            if (typeof onPhaseChange === 'function') onPhaseChange('depart');
        }, rallyMs);

        scheduleOneShot(() => {
            ids.forEach((id) => {
                const actor = actors.get(id);
                if (actor && (actor.phase === 'depart' || actor.phase === 'rally')) actors.delete(id);
            });
            applyDomPositions();
            if (typeof onComplete === 'function') onComplete();
        }, rallyMs + departMs);
    }

    // 播放探险归队小人从南路走回营地的动画
    function playReturnSequence({ memberIds = [], survivorsById = {}, destName = '废土', returnMs = 2000, onComplete = null } = {}) {
        const ids = Array.from(new Set((Array.isArray(memberIds) ? memberIds : []).filter(Boolean)));
        if (!ids.length) {
            if (typeof onComplete === 'function') onComplete();
            return;
        }
        ids.forEach((id, idx) => {
            const surv = survivorsById[id] || { id, name: id === 'lead' ? '主角' : id, status: 'member', roleTitle: '队员' };
            actors.set(id, {
                id,
                name: surv.name || id,
                status: surv.status || 'member',
                roleTitle: surv.roleTitle || '队员',
                x: 38 + idx * 5,
                y: 94,
                targetX: 47 + idx * 5,
                targetY: 60 + (idx % 2) * 3,
                facing: 'right',
                state: 'walking',
                phase: 'return',
                pauseTicks: 0,
                bubble: idx === 0 ? `从${destName}归队了！` : '平安回来了',
                bubbleTicks: 22,
                seed: hashText(`${id}|return`),
                chatCooldown: 20,
            });
        });
        applyDomPositions();
        scheduleOneShot(() => {
            ids.forEach((id) => {
                const actor = actors.get(id);
                if (actor && actor.phase === 'return') {
                    actor.phase = 'normal';
                    actor.state = 'idle';
                    actor.pauseTicks = 6;
                }
            });
            applyDomPositions();
            if (typeof onComplete === 'function') onComplete();
        }, returnMs);
    }

    // 播放留守 NPC 自主赶赴突发事件现场处理并冒泡播报的视觉动画
    function playAutonomousEventAction({
        actorId,
        helperId = null,
        survivorsById = {},
        targetX = 50,
        targetY = 50,
        bubble = '我来处理！',
        outcomeBubble = '',
        durationMs = 2600,
        onComplete = null,
    } = {}) {
        const ids = [actorId, helperId].filter(Boolean);
        if (!ids.length) {
            if (typeof onComplete === 'function') onComplete();
            return;
        }
        ids.forEach((id, idx) => {
            const surv = survivorsById[id] || { id, name: id, status: 'member', roleTitle: '成员' };
            const prev = actors.get(id);
            const st = stationAnchors.get(id);
            const startX = prev?.x ?? st?.x ?? (44 + idx * 8);
            const startY = prev?.y ?? st?.y ?? 52;
            const destX = Math.max(14, Math.min(86, Number(targetX) + (idx === 0 ? -3 : 4)));
            const destY = Math.max(20, Math.min(84, Number(targetY) + 4));
            actors.set(id, {
                id,
                name: surv.name || id,
                status: surv.status || 'member',
                roleTitle: surv.roleTitle || '成员',
                x: startX,
                y: startY,
                targetX: destX,
                targetY: destY,
                facing: destX >= startX ? 'right' : 'left',
                state: 'walking',
                phase: 'event-handle',
                pauseTicks: 0,
                bubble: idx === 0 ? bubble : '我来搭把手！',
                bubbleTicks: 24,
                seed: hashText(`${id}|event-handle`),
                chatCooldown: 40,
            });
        });
        applyDomPositions();

        scheduleOneShot(() => {
            if (outcomeBubble) {
                const leadActor = actors.get(actorId);
                if (leadActor && leadActor.phase === 'event-handle') {
                    leadActor.bubble = outcomeBubble;
                    leadActor.bubbleTicks = 18;
                }
                applyDomPositions();
            }
            scheduleOneShot(() => {
                ids.forEach((id) => {
                    const actor = actors.get(id);
                    if (actor && actor.phase === 'event-handle') {
                        actor.phase = 'normal';
                        actor.state = 'idle';
                        actor.pauseTicks = 8;
                    }
                });
                applyDomPositions();
                if (typeof onComplete === 'function') onComplete();
            }, Math.round(durationMs * 0.45));
        }, Math.round(durationMs * 0.55));
    }

    function start(stage = null) {
        if (stage) stageEl = stage;
        applyDomPositions();
        if (timer != null) return;
        timer = setInterval(step, tickMs);
        timer?.unref?.();
    }

    function stop() {
        if (timer != null) {
            clearInterval(timer);
            timer = null;
        }
    }

    function destroy() {
        stop();
        for (const id of activeTimers) clearTimeout(id);
        activeTimers.clear();
    }

    function getSnapshot() {
        return Array.from(actors.values()).map((a) => ({ ...a }));
    }

    function getActorPosition(targetId) {
        const a = actors.get(targetId);
        if (a) return { x: a.x, y: a.y, source: 'roamer' };
        const st = stationAnchors.get(targetId);
        if (st) return { x: st.x, y: st.y, source: 'station' };
        return null;
    }

    // 返回与指定角色（无论闲逛还是驻守在建筑上）距离最近的同场角色列表
    function getNearbySurvivors(targetId, maxDist = 26) {
        const origin = actors.get(targetId) || stationAnchors.get(targetId);
        if (!origin) return [];
        const nearby = [];
        for (const a of actors.values()) {
            if (a.id === targetId || a.phase === 'depart') continue;
            const d = dist(origin, a);
            if (d <= maxDist) nearby.push({ id: a.id, distance: Math.round(d), relation: 'roaming-nearby' });
        }
        for (const st of stationAnchors.values()) {
            if (st.id === targetId) continue;
            const d = dist(origin, st);
            if (d <= maxDist) nearby.push({ id: st.id, distance: Math.round(d), relation: 'station-nearby' });
        }
        nearby.sort((x, y) => x.distance - y.distance);
        return nearby;
    }

    // 派遣指定角色跑向目标位置并在任务期间驻留现场（如处理突发事件、深入交谈、巡视据点），绝不再随机乱晃
    function dispatchToTask({
        taskId,
        actorIds = [],
        survivorsById = {},
        targetX = 50,
        targetY = 50,
        phase = 'event-handle',
        walkBubbles = {},
        arriveBubbles = {},
        faceX = null,
    } = {}) {
        const ids = Array.from(new Set((Array.isArray(actorIds) ? actorIds : []).filter(Boolean)));
        if (!ids.length) return;
        const safeTargetX = Math.max(12, Math.min(88, Number(targetX) || 50));
        const safeTargetY = Math.max(18, Math.min(86, Number(targetY) || 50));
        ids.forEach((id, idx) => {
            const surv = survivorsById[id] || { id, name: id === 'lead' ? '主角' : id, status: 'member', roleTitle: '成员' };
            const prev = actors.get(id);
            const st = stationAnchors.get(id);
            const startX = prev?.x ?? st?.x ?? (46 + idx * 5);
            const startY = prev?.y ?? st?.y ?? 52;
            const offsetX = ids.length > 1 ? (idx - (ids.length - 1) / 2) * 6.5 : 0;
            const destX = Math.max(12, Math.min(88, safeTargetX + offsetX));
            const destY = safeTargetY;
            const alreadyNear = Math.hypot(destX - startX, destY - startY) <= 4.1;
            const walkMsg = typeof walkBubbles === 'string' ? walkBubbles : (walkBubbles[id] || '');
            const arriveMsg = typeof arriveBubbles === 'string' ? arriveBubbles : (arriveBubbles[id] || walkMsg);
            actors.set(id, {
                id,
                name: surv.name || id,
                status: surv.status || 'member',
                roleTitle: surv.roleTitle || '成员',
                x: startX,
                y: startY,
                targetX: destX,
                targetY: destY,
                facing: (Number.isFinite(faceX) ? faceX : destX) >= startX ? 'right' : 'left',
                state: alreadyNear ? (phase === 'interacting' ? 'chatting' : 'idle') : 'walking',
                phase,
                taskId: String(taskId || ''),
                fromStation: Boolean(!prev && st),
                arrived: alreadyNear,
                arriveBubble: arriveMsg,
                arriveFaceX: Number.isFinite(faceX) ? faceX : safeTargetX,
                pauseTicks: 0,
                bubble: alreadyNear ? arriveMsg : (walkMsg || arriveMsg),
                bubbleTicks: 9999,
                seed: prev?.seed ?? hashText(`${id}|task|${taskId || phase}`),
                chatCooldown: 999,
            });
        });
        applyDomPositions();
    }

    // 让指定 NPC 原地停步等待（如事件关联 NPC 或正在深入交谈的对象），避免对话期间掉头乱走
    function anchorActorInPlace({
        taskId,
        actorId,
        survivorsById = {},
        faceX = null,
        bubble = '',
        phase = 'interacting',
    } = {}) {
        if (!actorId) return;
        const prev = actors.get(actorId);
        const st = stationAnchors.get(actorId);
        const pos = prev || st;
        if (!pos) return;
        const surv = survivorsById[actorId] || { id: actorId, name: prev?.name || st?.name || actorId, status: 'member', roleTitle: '成员' };
        const x = Number(pos.x) || 50;
        const y = Number(pos.y) || 52;
        actors.set(actorId, {
            id: actorId,
            name: surv.name || actorId,
            status: surv.status || 'member',
            roleTitle: surv.roleTitle || '成员',
            x,
            y,
            targetX: x,
            targetY: y,
            facing: Number.isFinite(faceX) ? (faceX >= x ? 'right' : 'left') : (prev?.facing || 'right'),
            state: phase === 'interacting' ? 'chatting' : 'idle',
            phase,
            taskId: String(taskId || ''),
            fromStation: Boolean(!prev && st),
            arrived: true,
            arriveBubble: bubble,
            arriveFaceX: Number.isFinite(faceX) ? faceX : null,
            pauseTicks: 0,
            bubble,
            bubbleTicks: 9999,
            seed: prev?.seed ?? hashText(`${actorId}|anchor|${taskId || phase}`),
            chatCooldown: 999,
        });
        applyDomPositions();
    }

    // 释放指定任务锁定的角色（恢复自然漫步；若原属建筑值守则移回岗位）
    function releaseTask(taskId) {
        const key = String(taskId || '');
        if (!key) return;
        for (const [id, actor] of Array.from(actors.entries())) {
            if (actor.taskId !== key) continue;
            if (actor.fromStation) {
                actors.delete(id);
                continue;
            }
            actor.phase = id === 'lead' ? 'player-idle' : 'normal';
            actor.taskId = '';
            actor.arrived = false;
            actor.arriveBubble = '';
            actor.arriveFaceX = null;
            actor.state = 'idle';
            actor.pauseTicks = 8;
            actor.bubbleTicks = Math.min(actor.bubbleTicks, 6);
            actor.chatCooldown = 16;
        }
        applyDomPositions();
    }

    // 轻量引导空闲角色向某个地块走过去看看（用于建造/升级时的生活化小动作，绝不锁死）
    function nudgeActorToward({ actorId = 'lead', targetX = 50, targetY = 50, bubble = '' } = {}) {
        const actor = actors.get(actorId);
        if (!actor || (actor.phase && actor.phase !== 'normal')) return;
        actor.targetX = Math.max(14, Math.min(86, Number(targetX) || 50));
        actor.targetY = Math.max(20, Math.min(84, Number(targetY) || 50));
        actor.pauseTicks = 0;
        actor.state = 'walking';
        actor.facing = actor.targetX >= actor.x ? 'right' : 'left';
        if (bubble) {
            actor.bubble = bubble;
            actor.bubbleTicks = 16;
            actor.chatCooldown = 22;
        }
        applyDomPositions();
    }

    // 打开打招呼弹窗时短暂驻足当前 NPC，避免背后跑开
    function pauseActor(actorId, ticks = 28) {
        const actor = actors.get(actorId);
        if (!actor || (actor.phase && actor.phase !== 'normal')) return;
        actor.state = 'chatting';
        actor.pauseTicks = Math.max(actor.pauseTicks || 0, ticks);
        applyDomPositions();
    }

    function getLeadPosition() {
        const a = actors.get('lead') || stationAnchors.get('lead');
        if (!a) return { x: 50, y: 55, zoneId: currentZoneId };
        return { x: a.x, y: a.y, zoneId: currentZoneId };
    }

    return {
        sync,
        setZone,
        setChatterPool,
        moveLeadTo,
        getLeadPosition,
        start,
        stop,
        destroy,
        step,
        playDepartureSequence,
        playReturnSequence,
        playAutonomousEventAction,
        dispatchToTask,
        anchorActorInPlace,
        releaseTask,
        nudgeActorToward,
        pauseActor,
        getActorPosition,
        getSnapshot,
        getNearbySurvivors,
    };
}
