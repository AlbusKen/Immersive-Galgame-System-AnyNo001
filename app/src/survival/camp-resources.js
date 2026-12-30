import { getBuildingDefV2, INDUSTRY_RESOURCES_BY_ID, V2_BUILDING_CATALOG } from './industry-engine.js';

export function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

export function round2(v) {
    return Math.round(v * 100) / 100;
}

const cachedResDefsByConfig = new WeakMap();
const cachedBldgDefsByConfig = new WeakMap();

export function getResourceDefsMap(config) {
    if (config && typeof config === 'object' && cachedResDefsByConfig.has(config)) {
        return cachedResDefsByConfig.get(config);
    }
    const map = new Map();
    for (const def of Object.values(INDUSTRY_RESOURCES_BY_ID)) {
        map.set(def.id, def);
    }
    for (const def of config?.resources || []) {
        map.set(def.id, def);
    }
    if (config && typeof config === 'object') cachedResDefsByConfig.set(config, map);
    return map;
}

export function getBuildingDefsMap(config, customRegistry = null) {
    const hasCustom = Boolean(customRegistry?.buildings && Object.keys(customRegistry.buildings).length > 0);
    if (!hasCustom && config && typeof config === 'object' && cachedBldgDefsByConfig.has(config)) {
        return cachedBldgDefsByConfig.get(config);
    }
    const map = new Map();
    for (const def of V2_BUILDING_CATALOG) {
        map.set(def.id, def);
    }
    for (const def of config?.buildings || []) {
        const merged = getBuildingDefV2(def.id, config, customRegistry);
        map.set(def.id, merged || def);
    }
    if (hasCustom) {
        for (const [id, def] of Object.entries(customRegistry.buildings)) {
            if (def) map.set(id, def);
        }
    } else if (config && typeof config === 'object') {
        cachedBldgDefsByConfig.set(config, map);
    }
    return map;
}

export function applyResourceChange(camp, config, resId, delta) {
    const resDefs = getResourceDefsMap(config);
    const def = resDefs.get(resId);
    const before = Number(camp.resources[resId]) || 0;
    const rawAfter = before + delta;
    const min = def ? (def.allowNegative ? def.min : Math.max(0, def.min ?? 0)) : 0;
    const max = def && Number.isFinite(def.max) ? def.max : Infinity;
    const after = round2(clamp(rawAfter, min, max));
    const deficit = rawAfter < min ? round2(min - rawAfter) : 0;
    camp.resources[resId] = after;
    return { resId, before, after, delta: round2(after - before), requested: delta, deficit };
}

export function resolveCampResourceId(camp, config, preferredIds = [], fallbackName = '') {
    const resources = camp?.resources || {};
    const defs = Array.isArray(config?.resources) ? config.resources : [];
    for (const id of preferredIds) {
        if (Object.prototype.hasOwnProperty.call(resources, id) || defs.some((d) => d.id === id)) {
            return id;
        }
    }
    if (fallbackName) {
        const hit = defs.find((d) => d.name === fallbackName);
        if (hit) return hit.id;
    }
    return preferredIds[0] || '';
}
