// survival_config v1 严格校验器（纯函数、零宿主/UI 依赖，供运行时与 build-card.js 共享同一份规则）。
// 约束：
// 1. 仅支持 version === 1；遇到未知高版本 fail-closed 返回 unsupported-config-version；
// 2. 所有层级严格白名单，出现未知字段一律拒收（unknown-field）；
// 3. 覆盖资源、建筑目录、地块、目的地、时间线、难度、开局方案、立绘套件引用与营地规则；
// 4. 校验跨表引用一致性（建筑费用/产出/维护资源必须存在，地块初始建筑与等级必须存在）。

import { BACKBONE_TECH_MAP } from '../tech-zeitgeist-engine.js';

export const SURVIVAL_CONFIG_VERSION = 1;

export const BUILDING_CATEGORIES = Object.freeze(['shelter', 'production', 'defense', 'medical', 'facility', 'wall']);
export const DESTINATION_DANGERS = Object.freeze(['low', 'medium', 'high', 'extreme']);
export const TIMELINE_KINDS = Object.freeze(['milestone', 'crisis', 'raid', 'weather', 'opportunity']);
export const SPRITE_FALLBACK_MODES = Object.freeze(['silhouette', 'single-layer']);
export const EFFECT_PRIMITIVES = Object.freeze(['produce', 'capacity', 'defense', 'morale', 'heal', 'unlock']);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TOP_LEVEL_KEYS = Object.freeze([
    'version',
    'schemaVersion',
    'resources',
    'buildings',
    'lots',
    'destinations',
    'timeline',
    'difficulty',
    'scenarios',
    'spriteKit',
    'rules',
    'starterMembers',
    'eras',
    'megaprojects',
]);

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function addErr(errors, path, code, message, detail) {
    errors.push({ path, code, message, ...(detail !== undefined ? { detail } : {}) });
}

function checkAllowedKeys(obj, allowed, path, errors) {
    const set = new Set(allowed);
    for (const key of Object.keys(obj)) {
        if (!set.has(key)) {
            addErr(errors, path ? `${path}.${key}` : key, 'unknown-field', `未知字段：${key}`);
        }
    }
}

function checkId(value, path, errors) {
    if (typeof value !== 'string' || !ID_RE.test(value.trim())) {
        addErr(errors, path, 'invalid-id', 'ID 必须为 1–64 位字母数字/下划线/连字符');
        return '';
    }
    return value.trim();
}

function checkText(value, path, errors, { max = 120, optional = false, fallback = '' } = {}) {
    if (value === undefined) {
        if (optional) return fallback;
        addErr(errors, path, 'required-text', '必填文本缺失');
        return '';
    }
    if (typeof value !== 'string') {
        addErr(errors, path, 'invalid-text', '必须为字符串');
        return '';
    }
    const trimmed = value.trim();
    if (!trimmed && !optional) {
        addErr(errors, path, 'required-text', '文本不能为空');
        return '';
    }
    if (trimmed.length > max) {
        addErr(errors, path, 'text-too-long', `文本超过上限 ${max} 字`, { max, actual: trimmed.length });
        return '';
    }
    return trimmed;
}

function checkNumber(value, path, errors, { min = -Infinity, max = Infinity, integer = false, optional = false, fallback = 0 } = {}) {
    if (value === undefined) {
        if (optional) return fallback;
        addErr(errors, path, 'required-number', '必填数值缺失');
        return fallback;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        addErr(errors, path, 'invalid-number', '必须为有限数值');
        return fallback;
    }
    if (integer && !Number.isInteger(value)) {
        addErr(errors, path, 'expected-integer', '必须为整数');
        return fallback;
    }
    if (value < min || value > max) {
        addErr(errors, path, 'out-of-range', `数值越界（要求 ${min}..${max}）`, { min, max, actual: value });
        return fallback;
    }
    return value;
}

function checkEnum(value, allowed, path, errors, { optional = false, fallback = '' } = {}) {
    if (value === undefined) {
        if (optional) return fallback;
        addErr(errors, path, 'required-enum', '必填枚举缺失', { allowed });
        return fallback;
    }
    if (typeof value !== 'string' || !allowed.includes(value)) {
        addErr(errors, path, 'invalid-enum', `枚举值非法：${String(value)}`, { allowed });
        return fallback;
    }
    return value;
}

function checkBool(value, path, errors, fallback = false) {
    if (value === undefined) return fallback;
    if (typeof value !== 'boolean') {
        addErr(errors, path, 'expected-boolean', '必须为布尔值');
        return fallback;
    }
    return value;
}

function validateResourceMap(raw, path, resourceIds, errors, { allowNegative = false, allowZero = false, optional = true } = {}) {
    if (raw === undefined) {
        if (optional) return {};
        addErr(errors, path, 'required-object', '必填资源映射缺失');
        return {};
    }
    if (!isPlainObject(raw)) {
        addErr(errors, path, 'expected-object', '资源映射必须为对象');
        return {};
    }
    const out = {};
    for (const [resId, amount] of Object.entries(raw)) {
        const entryPath = `${path}.${resId}`;
        if (!resourceIds.has(resId)) {
            addErr(errors, entryPath, 'unknown-resource', `引用了未定义的资源：${resId}`);
            continue;
        }
        const min = allowNegative ? -100000 : (allowZero ? 0 : 0.0001);
        const val = checkNumber(amount, entryPath, errors, { min, max: 100000 });
        if (!allowZero && val === 0) {
            addErr(errors, entryPath, 'out-of-range', '资源数量不能为 0');
            continue;
        }
        out[resId] = val;
    }
    return out;
}

function validateResources(raw, errors) {
    if (!Array.isArray(raw) || raw.length === 0) {
        addErr(errors, 'resources', 'required-array', 'resources 必须为非空数组');
        return { list: [], ids: new Set() };
    }
    const list = [];
    const ids = new Set();
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        const p = `resources[${i}]`;
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '资源项必须为对象');
            continue;
        }
        checkAllowedKeys(item, [
            'id', 'name', 'unit', 'initial', 'min', 'max', 'allowNegative',
            'maxPerTurnDelta', 'dailyConsumePerMember', 'icon',
        ], p, errors);
        const id = checkId(item.id, `${p}.id`, errors);
        if (id) {
            if (ids.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的资源 ID：${id}`);
            ids.add(id);
        }
        const name = checkText(item.name, `${p}.name`, errors, { max: 32 });
        const unit = checkText(item.unit, `${p}.unit`, errors, { max: 12, optional: true, fallback: '' });
        const allowNegative = checkBool(item.allowNegative, `${p}.allowNegative`, errors, false);
        const defaultMin = allowNegative ? -100 : 0;
        const min = checkNumber(item.min, `${p}.min`, errors, {
            min: allowNegative ? -100000 : 0,
            max: 100000,
            optional: true,
            fallback: defaultMin,
        });
        if (!allowNegative && min < 0) {
            addErr(errors, `${p}.min`, 'negative-disallowed', 'allowNegative 为 false 时 min 不得小于 0');
        }
        const max = item.max == null
            ? null
            : checkNumber(item.max, `${p}.max`, errors, { min: min, max: 1000000 });
        const initial = checkNumber(item.initial, `${p}.initial`, errors, { min, max: max ?? 1000000, optional: true, fallback: Math.max(0, min) });
        const maxPerTurnDelta = checkNumber(item.maxPerTurnDelta, `${p}.maxPerTurnDelta`, errors, { min: 1, max: 10000, optional: true, fallback: 20 });
        const dailyConsumePerMember = checkNumber(item.dailyConsumePerMember, `${p}.dailyConsumePerMember`, errors, { min: 0, max: 1000, optional: true, fallback: 0 });
        const icon = checkText(item.icon, `${p}.icon`, errors, { max: 32, optional: true, fallback: 'box' });
        list.push({ id, name, unit, initial, min, max, allowNegative, maxPerTurnDelta, dailyConsumePerMember, icon });
    }
    return { list, ids };
}

function validateEffects(raw, path, resourceIds, errors) {
    if (raw === undefined) return {};
    if (!isPlainObject(raw)) {
        addErr(errors, path, 'expected-object', 'effects 必须为对象');
        return {};
    }
    checkAllowedKeys(raw, EFFECT_PRIMITIVES, path, errors);
    const out = {};
    if (raw.produce !== undefined) {
        out.produce = validateResourceMap(raw.produce, `${path}.produce`, resourceIds, errors, { allowNegative: false, allowZero: false });
    }
    if (raw.capacity !== undefined) {
        if (!isPlainObject(raw.capacity)) {
            addErr(errors, `${path}.capacity`, 'expected-object', 'effects.capacity 必须为对象');
        } else {
            checkAllowedKeys(raw.capacity, ['beds', 'workers', 'storage'], `${path}.capacity`, errors);
            out.capacity = {};
            if (raw.capacity.beds !== undefined) out.capacity.beds = checkNumber(raw.capacity.beds, `${path}.capacity.beds`, errors, { min: 0, max: 500, integer: true });
            if (raw.capacity.workers !== undefined) out.capacity.workers = checkNumber(raw.capacity.workers, `${path}.capacity.workers`, errors, { min: 0, max: 500, integer: true });
            if (raw.capacity.storage !== undefined) out.capacity.storage = checkNumber(raw.capacity.storage, `${path}.capacity.storage`, errors, { min: 0, max: 100000, integer: true });
        }
    }
    if (raw.defense !== undefined) {
        out.defense = checkNumber(raw.defense, `${path}.defense`, errors, { min: 0, max: 10000, integer: true });
    }
    if (raw.morale !== undefined) {
        out.morale = checkNumber(raw.morale, `${path}.morale`, errors, { min: -50, max: 50, integer: true });
    }
    if (raw.heal !== undefined) {
        out.heal = checkNumber(raw.heal, `${path}.heal`, errors, { min: 0, max: 100, integer: true });
    }
    if (raw.unlock !== undefined) {
        if (!isPlainObject(raw.unlock)) {
            addErr(errors, `${path}.unlock`, 'expected-object', 'effects.unlock 必须为对象');
        } else {
            checkAllowedKeys(raw.unlock, ['ring', 'buildings', 'posts'], `${path}.unlock`, errors);
            out.unlock = {};
            if (raw.unlock.ring !== undefined) out.unlock.ring = checkNumber(raw.unlock.ring, `${path}.unlock.ring`, errors, { min: 0, max: 4, integer: true });
            if (raw.unlock.buildings !== undefined) {
                if (!Array.isArray(raw.unlock.buildings)) addErr(errors, `${path}.unlock.buildings`, 'expected-array', '必须为字符串数组');
                else out.unlock.buildings = raw.unlock.buildings.map((id, idx) => checkId(id, `${path}.unlock.buildings[${idx}]`, errors));
            }
            if (raw.unlock.posts !== undefined) {
                if (!Array.isArray(raw.unlock.posts)) addErr(errors, `${path}.unlock.posts`, 'expected-array', '必须为字符串数组');
                else out.unlock.posts = raw.unlock.posts.map((id, idx) => checkId(id, `${path}.unlock.posts[${idx}]`, errors));
            }
        }
    }
    return out;
}

function validateRequires(raw, path, errors) {
    if (raw === undefined) return {};
    if (!isPlainObject(raw)) {
        addErr(errors, path, 'expected-object', 'requires 必须为对象');
        return {};
    }
    checkAllowedKeys(raw, ['wallLevel', 'buildings', 'day', 'techId'], path, errors);
    const out = {};
    if (raw.techId !== undefined) {
        out.techId = checkId(raw.techId, `${path}.techId`, errors);
        if (out.techId && !Object.hasOwn(BACKBONE_TECH_MAP, out.techId)) {
            addErr(errors, `${path}.techId`, 'unknown-tech', `前置科技不存在：${out.techId}`);
        }
    }
    if (raw.wallLevel !== undefined) out.wallLevel = checkNumber(raw.wallLevel, `${path}.wallLevel`, errors, { min: 0, max: 10, integer: true });
    if (raw.day !== undefined) out.day = checkNumber(raw.day, `${path}.day`, errors, { min: 1, max: 9999, integer: true });
    if (raw.buildings !== undefined) {
        if (!isPlainObject(raw.buildings)) {
            addErr(errors, `${path}.buildings`, 'expected-object', 'requires.buildings 必须为对象');
        } else {
            out.buildings = {};
            for (const [bId, lv] of Object.entries(raw.buildings)) {
                checkId(bId, `${path}.buildings.${bId}`, errors);
                out.buildings[bId] = checkNumber(lv, `${path}.buildings.${bId}`, errors, { min: 1, max: 10, integer: true });
            }
        }
    }
    return out;
}

function validateBuildings(raw, resourceIds, errors) {
    if (!Array.isArray(raw) || raw.length === 0) {
        addErr(errors, 'buildings', 'required-array', 'buildings 必须为非空数组');
        return { list: [], byId: new Map() };
    }
    const list = [];
    const byId = new Map();
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        const p = `buildings[${i}]`;
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '建筑定义必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'name', 'category', 'ring', 'maxCount', 'description', 'ability', 'levels'], p, errors);
        const id = checkId(item.id, `${p}.id`, errors);
        if (id && byId.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的建筑 ID：${id}`);
        const name = checkText(item.name, `${p}.name`, errors, { max: 40 });
        const category = checkEnum(item.category, BUILDING_CATEGORIES, `${p}.category`, errors, { optional: true, fallback: 'facility' });
        const ring = item.ring == null ? null : checkNumber(item.ring, `${p}.ring`, errors, { min: 0, max: 4, integer: true });
        const maxCount = item.maxCount == null ? null : checkNumber(item.maxCount, `${p}.maxCount`, errors, { min: 1, max: 64, integer: true });
        const description = checkText(item.description, `${p}.description`, errors, { max: 200, optional: true, fallback: '' });
        const ability = item.ability == null
            ? null
            : checkEnum(item.ability, ['str', 'dex', 'con', 'int', 'wis', 'cha'], `${p}.ability`, errors);
        const levels = [];
        if (!Array.isArray(item.levels) || item.levels.length === 0) {
            addErr(errors, `${p}.levels`, 'required-array', '建筑 levels 必须为非空数组');
        } else {
            for (let j = 0; j < item.levels.length; j += 1) {
                const lv = item.levels[j];
                const lp = `${p}.levels[${j}]`;
                if (!isPlainObject(lv)) {
                    addErr(errors, lp, 'expected-object', '建筑等级项必须为对象');
                    continue;
                }
                checkAllowedKeys(lv, ['level', 'cost', 'buildDays', 'workerSlots', 'effects', 'requires', 'upkeep'], lp, errors);
                const level = checkNumber(lv.level, `${lp}.level`, errors, { min: 1, max: 10, integer: true, optional: true, fallback: j + 1 });
                if (level !== j + 1) {
                    addErr(errors, `${lp}.level`, 'non-sequential-level', `建筑等级必须从 1 连续递增，期望 ${j + 1}，实际 ${level}`);
                }
                const cost = validateResourceMap(lv.cost, `${lp}.cost`, resourceIds, errors, { allowNegative: false, allowZero: true, optional: false });
                const buildDays = checkNumber(lv.buildDays, `${lp}.buildDays`, errors, { min: 0, max: 60, integer: true });
                const workerSlots = checkNumber(lv.workerSlots, `${lp}.workerSlots`, errors, { min: 0, max: 32, integer: true });
                const effects = validateEffects(lv.effects, `${lp}.effects`, resourceIds, errors);
                const requires = validateRequires(lv.requires, `${lp}.requires`, errors);
                const upkeep = validateResourceMap(lv.upkeep, `${lp}.upkeep`, resourceIds, errors, { allowNegative: false, allowZero: false, optional: true });
                levels.push({ level, cost, buildDays, workerSlots, effects, requires, upkeep });
            }
        }
        const entry = { id, name, category, ring, maxCount, description, ability, levels };
        list.push(entry);
        if (id) byId.set(id, entry);
    }

    // 校验 requires.buildings 引用存在
    for (let i = 0; i < list.length; i += 1) {
        const b = list[i];
        for (let j = 0; j < b.levels.length; j += 1) {
            const reqB = b.levels[j].requires?.buildings;
            if (!reqB) continue;
            for (const [refId, refLv] of Object.entries(reqB)) {
                const target = byId.get(refId);
                if (!target) {
                    addErr(errors, `buildings[${i}].levels[${j}].requires.buildings.${refId}`, 'unknown-building', `前置建筑不存在：${refId}`);
                } else if (refLv > target.levels.length) {
                    addErr(errors, `buildings[${i}].levels[${j}].requires.buildings.${refId}`, 'out-of-range', `前置建筑 ${refId} 最高等级为 ${target.levels.length}`);
                }
            }
        }
    }
    return { list, byId };
}

function validateLots(raw, buildingById, errors) {
    if (!Array.isArray(raw) || raw.length === 0) {
        addErr(errors, 'lots', 'required-array', 'lots 必须为非空数组');
        return [];
    }
    const out = [];
    const ids = new Set();
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        const p = `lots[${i}]`;
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '地块项必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'ring', 'label', 'angle', 'initialBuilding'], p, errors);
        const id = checkId(item.id, `${p}.id`, errors);
        if (id) {
            if (ids.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的地块 ID：${id}`);
            ids.add(id);
        }
        const ring = checkNumber(item.ring, `${p}.ring`, errors, { min: 0, max: 4, integer: true });
        const label = checkText(item.label, `${p}.label`, errors, { max: 32, optional: true, fallback: id });
        const angle = item.angle == null ? null : checkNumber(item.angle, `${p}.angle`, errors, { min: 0, max: 360 });
        let initialBuilding = null;
        if (item.initialBuilding !== undefined && item.initialBuilding !== null) {
            if (!isPlainObject(item.initialBuilding)) {
                addErr(errors, `${p}.initialBuilding`, 'expected-object', 'initialBuilding 必须为对象或 null');
            } else {
                checkAllowedKeys(item.initialBuilding, ['buildingId', 'level'], `${p}.initialBuilding`, errors);
                const bId = checkId(item.initialBuilding.buildingId, `${p}.initialBuilding.buildingId`, errors);
                const lv = checkNumber(item.initialBuilding.level, `${p}.initialBuilding.level`, errors, { min: 1, max: 10, integer: true, optional: true, fallback: 1 });
                const def = buildingById.get(bId);
                if (bId && !def) {
                    addErr(errors, `${p}.initialBuilding.buildingId`, 'unknown-building', `初始建筑不存在：${bId}`);
                } else if (def && lv > def.levels.length) {
                    addErr(errors, `${p}.initialBuilding.level`, 'out-of-range', `初始建筑 ${bId} 等级越界（最大 ${def.levels.length}）`);
                }
                initialBuilding = { buildingId: bId, level: lv };
            }
        }
        out.push({ id, ring, label, angle, initialBuilding });
    }
    return out;
}

function validateDestinations(raw, resourceIds, errors) {
    if (!Array.isArray(raw) || raw.length === 0) {
        addErr(errors, 'destinations', 'required-array', 'destinations 必须为非空数组');
        return [];
    }
    const out = [];
    const ids = new Set();
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        const p = `destinations[${i}]`;
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '目的地项必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'name', 'danger', 'travelSlots', 'lootTable', 'enemyPool', 'survivorChance', 'description'], p, errors);
        const id = checkId(item.id, `${p}.id`, errors);
        if (id) {
            if (ids.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的目的地 ID：${id}`);
            ids.add(id);
        }
        const name = checkText(item.name, `${p}.name`, errors, { max: 40 });
        const danger = checkEnum(item.danger, DESTINATION_DANGERS, `${p}.danger`, errors);
        const travelSlots = checkNumber(item.travelSlots, `${p}.travelSlots`, errors, { min: 1, max: 12, integer: true });
        const survivorChance = checkNumber(item.survivorChance, `${p}.survivorChance`, errors, { min: 0, max: 1, optional: true, fallback: 0.25 });
        const description = checkText(item.description, `${p}.description`, errors, { max: 240, optional: true, fallback: '' });

        const lootTable = [];
        if (item.lootTable !== undefined) {
            if (!Array.isArray(item.lootTable)) {
                addErr(errors, `${p}.lootTable`, 'expected-array', 'lootTable 必须为数组');
            } else {
                for (let j = 0; j < item.lootTable.length; j += 1) {
                    const entry = item.lootTable[j];
                    const lp = `${p}.lootTable[${j}]`;
                    if (!isPlainObject(entry)) {
                        addErr(errors, lp, 'expected-object', 'lootTable 项必须为对象');
                        continue;
                    }
                    checkAllowedKeys(entry, ['resource', 'min', 'max', 'weight'], lp, errors);
                    const resId = checkId(entry.resource, `${lp}.resource`, errors);
                    if (resId && !resourceIds.has(resId)) {
                        addErr(errors, `${lp}.resource`, 'unknown-resource', `掉落表引用了未定义资源：${resId}`);
                    }
                    const min = checkNumber(entry.min, `${lp}.min`, errors, { min: 1, max: 10000, integer: true });
                    const max = checkNumber(entry.max, `${lp}.max`, errors, { min, max: 10000, integer: true });
                    const weight = checkNumber(entry.weight, `${lp}.weight`, errors, { min: 1, max: 1000, integer: true, optional: true, fallback: 10 });
                    lootTable.push({ resource: resId, min, max, weight });
                }
            }
        }

        const enemyPool = [];
        if (item.enemyPool !== undefined) {
            if (!Array.isArray(item.enemyPool)) {
                addErr(errors, `${p}.enemyPool`, 'expected-array', 'enemyPool 必须为数组');
            } else {
                for (let j = 0; j < item.enemyPool.length; j += 1) {
                    const enemyName = checkText(item.enemyPool[j], `${p}.enemyPool[${j}]`, errors, { max: 40 });
                    if (enemyName) enemyPool.push(enemyName);
                }
            }
        }
        out.push({ id, name, danger, travelSlots, lootTable, enemyPool, survivorChance, description });
    }
    return out;
}

function validateTimeline(raw, resourceIds, errors) {
    if (!Array.isArray(raw)) {
        addErr(errors, 'timeline', 'required-array', 'timeline 必须为数组');
        return [];
    }
    const out = [];
    const ids = new Set();
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        const p = `timeline[${i}]`;
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '时间线节点必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'day', 'title', 'kind', 'brief', 'effects', 'raidStrength'], p, errors);
        const id = checkId(item.id, `${p}.id`, errors);
        if (id) {
            if (ids.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的时间线节点 ID：${id}`);
            ids.add(id);
        }
        const day = checkNumber(item.day, `${p}.day`, errors, { min: 1, max: 9999, integer: true });
        const title = checkText(item.title, `${p}.title`, errors, { max: 60 });
        const kind = checkEnum(item.kind, TIMELINE_KINDS, `${p}.kind`, errors);
        const brief = checkText(item.brief, `${p}.brief`, errors, { max: 200 });
        const raidStrength = item.raidStrength == null
            ? null
            : checkNumber(item.raidStrength, `${p}.raidStrength`, errors, { min: 1, max: 10000, integer: true });
        let effects = null;
        if (item.effects != null) {
            if (!isPlainObject(item.effects)) {
                addErr(errors, `${p}.effects`, 'expected-object', 'timeline.effects 必须为对象');
            } else {
                checkAllowedKeys(item.effects, ['resources', 'morale'], `${p}.effects`, errors);
                effects = {
                    resources: validateResourceMap(item.effects.resources, `${p}.effects.resources`, resourceIds, errors, { allowNegative: true, allowZero: false, optional: true }),
                    morale: checkNumber(item.effects.morale, `${p}.effects.morale`, errors, { min: -100, max: 100, integer: true, optional: true, fallback: 0 }),
                };
            }
        }
        out.push({ id, day, title, kind, brief, effects, raidStrength });
    }
    out.sort((a, b) => a.day - b.day || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return out;
}

function validateDifficulty(raw, resourceIds, errors) {
    if (!isPlainObject(raw) || Object.keys(raw).length === 0) {
        addErr(errors, 'difficulty', 'required-object', 'difficulty 必须为非空对象');
        return {};
    }
    const out = {};
    for (const [key, item] of Object.entries(raw)) {
        const p = `difficulty.${key}`;
        checkId(key, p, errors);
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '难度配置项必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'name', 'description', 'resourceMult', 'consumeMult', 'dangerMult', 'moraleShift', 'startingMorale', 'startingResources'], p, errors);
        const id = item.id === undefined ? key : checkId(item.id, `${p}.id`, errors);
        if (id && id !== key) {
            addErr(errors, `${p}.id`, 'id-key-mismatch', `难度 id (${id}) 必须与键名 (${key}) 一致`);
        }
        const name = checkText(item.name, `${p}.name`, errors, { max: 32 });
        const description = checkText(item.description, `${p}.description`, errors, { max: 200, optional: true, fallback: '' });
        const resourceMult = checkNumber(item.resourceMult, `${p}.resourceMult`, errors, { min: 0.25, max: 4, optional: true, fallback: 1 });
        const consumeMult = checkNumber(item.consumeMult, `${p}.consumeMult`, errors, { min: 0.25, max: 4, optional: true, fallback: 1 });
        const dangerMult = checkNumber(item.dangerMult, `${p}.dangerMult`, errors, { min: 0.25, max: 4, optional: true, fallback: 1 });
        const moraleShift = checkNumber(item.moraleShift, `${p}.moraleShift`, errors, { min: -30, max: 30, integer: true, optional: true, fallback: 0 });
        const startingMorale = checkNumber(item.startingMorale, `${p}.startingMorale`, errors, { min: 0, max: 100, integer: true, optional: true, fallback: 60 });
        const startingResources = validateResourceMap(item.startingResources, `${p}.startingResources`, resourceIds, errors, { allowNegative: false, allowZero: true, optional: true });
        out[key] = { id: key, name, description, resourceMult, consumeMult, dangerMult, moraleShift, startingMorale, startingResources };
    }
    return out;
}

function validateScenarios(raw, resourceIds, errors) {
    if (raw === undefined) return {};
    if (!isPlainObject(raw)) {
        addErr(errors, 'scenarios', 'expected-object', 'scenarios 必须为对象');
        return {};
    }
    const out = {};
    for (const [key, item] of Object.entries(raw)) {
        const p = `scenarios.${key}`;
        checkId(key, p, errors);
        if (!isPlainObject(item)) {
            addErr(errors, p, 'expected-object', '开局方案必须为对象');
            continue;
        }
        checkAllowedKeys(item, ['id', 'name', 'description', 'startingResources', 'startingMembers', 'startingMorale', 'startingDay', 'unlockedRing'], p, errors);
        const id = item.id === undefined ? key : checkId(item.id, `${p}.id`, errors);
        if (id && id !== key) addErr(errors, `${p}.id`, 'id-key-mismatch', `开局 id (${id}) 必须与键名 (${key}) 一致`);
        const name = checkText(item.name, `${p}.name`, errors, { max: 40 });
        const description = checkText(item.description, `${p}.description`, errors, { max: 200, optional: true, fallback: '' });
        const startingResources = validateResourceMap(item.startingResources, `${p}.startingResources`, resourceIds, errors, { allowNegative: false, allowZero: true, optional: true });
        const startingMembers = checkNumber(item.startingMembers, `${p}.startingMembers`, errors, { min: 1, max: 32, integer: true, optional: true, fallback: 2 });
        const startingMorale = item.startingMorale == null
            ? null
            : checkNumber(item.startingMorale, `${p}.startingMorale`, errors, { min: 0, max: 100, integer: true });
        const startingDay = checkNumber(item.startingDay, `${p}.startingDay`, errors, { min: 1, max: 999, integer: true, optional: true, fallback: 1 });
        const unlockedRing = checkNumber(item.unlockedRing, `${p}.unlockedRing`, errors, { min: 0, max: 4, integer: true, optional: true, fallback: 1 });
        out[key] = { id: key, name, description, startingResources, startingMembers, startingMorale, startingDay, unlockedRing };
    }
    return out;
}

function validateSpriteKit(raw, errors) {
    if (!isPlainObject(raw)) {
        addErr(errors, 'spriteKit', 'required-object', 'spriteKit 必须为对象');
        return null;
    }
    checkAllowedKeys(raw, ['id', 'version', 'fallbackMode'], 'spriteKit', errors);
    const id = checkId(raw.id, 'spriteKit.id', errors);
    const version = checkNumber(raw.version, 'spriteKit.version', errors, { min: 1, max: 999, integer: true });
    const fallbackMode = checkEnum(raw.fallbackMode, SPRITE_FALLBACK_MODES, 'spriteKit.fallbackMode', errors, { optional: true, fallback: 'silhouette' });
    return { id, version, fallbackMode };
}

function validateRules(raw, resourceIds, errors) {
    const defaults = {
        moraleThresholds: [],
        randomEvents: [],
        randomEventChance: 0.35,
        defaultPerTurnResCap: 20,
        baseBuildPower: 1,
        wallBuildingId: 'wall',
        recruitRequirements: { minFavor: 20, minMorale: 30, requireBed: true },
        grudgeThreshold: -30,
    };
    if (raw === undefined) return defaults;
    if (!isPlainObject(raw)) {
        addErr(errors, 'rules', 'expected-object', 'rules 必须为对象');
        return defaults;
    }
    checkAllowedKeys(raw, [
        'moraleThresholds', 'randomEvents', 'randomEventChance',
        'defaultPerTurnResCap', 'baseBuildPower', 'wallBuildingId',
        'recruitRequirements', 'grudgeThreshold',
    ], 'rules', errors);

    const moraleThresholds = [];
    if (raw.moraleThresholds !== undefined) {
        if (!Array.isArray(raw.moraleThresholds)) {
            addErr(errors, 'rules.moraleThresholds', 'expected-array', 'moraleThresholds 必须为数组');
        } else {
            for (let i = 0; i < raw.moraleThresholds.length; i += 1) {
                const item = raw.moraleThresholds[i];
                const p = `rules.moraleThresholds[${i}]`;
                if (!isPlainObject(item)) {
                    addErr(errors, p, 'expected-object', '士气阈值事件必须为对象');
                    continue;
                }
                checkAllowedKeys(item, ['id', 'below', 'title', 'kind', 'brief', 'moralePenalty', 'workPenalty'], p, errors);
                const id = checkId(item.id, `${p}.id`, errors);
                const below = checkNumber(item.below, `${p}.below`, errors, { min: 1, max: 100, integer: true });
                const title = checkText(item.title, `${p}.title`, errors, { max: 40 });
                const kind = checkEnum(item.kind, ['unrest', 'strike', 'desertion', 'warning'], `${p}.kind`, errors, { optional: true, fallback: 'warning' });
                const brief = checkText(item.brief, `${p}.brief`, errors, { max: 160 });
                const moralePenalty = checkNumber(item.moralePenalty, `${p}.moralePenalty`, errors, { min: 0, max: 30, integer: true, optional: true, fallback: 0 });
                const workPenalty = checkNumber(item.workPenalty, `${p}.workPenalty`, errors, { min: 0, max: 1, optional: true, fallback: 0 });
                moraleThresholds.push({ id, below, title, kind, brief, moralePenalty, workPenalty });
            }
            moraleThresholds.sort((a, b) => a.below - b.below);
        }
    }

    const randomEvents = [];
    if (raw.randomEvents !== undefined) {
        if (!Array.isArray(raw.randomEvents)) {
            addErr(errors, 'rules.randomEvents', 'expected-array', 'randomEvents 必须为数组');
        } else {
            for (let i = 0; i < raw.randomEvents.length; i += 1) {
                const item = raw.randomEvents[i];
                const p = `rules.randomEvents[${i}]`;
                if (!isPlainObject(item)) {
                    addErr(errors, p, 'expected-object', '随机事件必须为对象');
                    continue;
                }
                checkAllowedKeys(item, ['id', 'weight', 'title', 'kind', 'brief', 'effects'], p, errors);
                const id = checkId(item.id, `${p}.id`, errors);
                const weight = checkNumber(item.weight, `${p}.weight`, errors, { min: 1, max: 1000, integer: true });
                const title = checkText(item.title, `${p}.title`, errors, { max: 40 });
                const kind = checkEnum(item.kind, ['weather', 'windfall', 'hazard', 'visitor', 'morale'], `${p}.kind`, errors, { optional: true, fallback: 'weather' });
                const brief = checkText(item.brief, `${p}.brief`, errors, { max: 180 });
                let effects = { resources: {}, morale: 0 };
                if (item.effects !== undefined) {
                    if (!isPlainObject(item.effects)) {
                        addErr(errors, `${p}.effects`, 'expected-object', '随机事件 effects 必须为对象');
                    } else {
                        checkAllowedKeys(item.effects, ['resources', 'morale'], `${p}.effects`, errors);
                        effects = {
                            resources: validateResourceMap(item.effects.resources, `${p}.effects.resources`, resourceIds, errors, { allowNegative: true, allowZero: false, optional: true }),
                            morale: checkNumber(item.effects.morale, `${p}.effects.morale`, errors, { min: -50, max: 50, integer: true, optional: true, fallback: 0 }),
                        };
                    }
                }
                randomEvents.push({ id, weight, title, kind, brief, effects });
            }
        }
    }

    const randomEventChance = checkNumber(raw.randomEventChance, 'rules.randomEventChance', errors, { min: 0, max: 1, optional: true, fallback: defaults.randomEventChance });
    const defaultPerTurnResCap = checkNumber(raw.defaultPerTurnResCap, 'rules.defaultPerTurnResCap', errors, { min: 1, max: 10000, optional: true, fallback: defaults.defaultPerTurnResCap });
    const baseBuildPower = checkNumber(raw.baseBuildPower, 'rules.baseBuildPower', errors, { min: 0.1, max: 20, optional: true, fallback: defaults.baseBuildPower });
    const wallBuildingId = raw.wallBuildingId === undefined ? defaults.wallBuildingId : checkId(raw.wallBuildingId, 'rules.wallBuildingId', errors);
    const grudgeThreshold = checkNumber(raw.grudgeThreshold, 'rules.grudgeThreshold', errors, { min: -100, max: 0, integer: true, optional: true, fallback: defaults.grudgeThreshold });

    let recruitRequirements = { ...defaults.recruitRequirements };
    if (raw.recruitRequirements !== undefined) {
        if (!isPlainObject(raw.recruitRequirements)) {
            addErr(errors, 'rules.recruitRequirements', 'expected-object', 'recruitRequirements 必须为对象');
        } else {
            checkAllowedKeys(raw.recruitRequirements, ['minFavor', 'minMorale', 'requireBed'], 'rules.recruitRequirements', errors);
            recruitRequirements = {
                minFavor: checkNumber(raw.recruitRequirements.minFavor, 'rules.recruitRequirements.minFavor', errors, { min: -100, max: 100, integer: true, optional: true, fallback: defaults.recruitRequirements.minFavor }),
                minMorale: checkNumber(raw.recruitRequirements.minMorale, 'rules.recruitRequirements.minMorale', errors, { min: 0, max: 100, integer: true, optional: true, fallback: defaults.recruitRequirements.minMorale }),
                requireBed: checkBool(raw.recruitRequirements.requireBed, 'rules.recruitRequirements.requireBed', errors, defaults.recruitRequirements.requireBed),
            };
        }
    }

    return {
        moraleThresholds,
        randomEvents,
        randomEventChance,
        defaultPerTurnResCap,
        baseBuildPower,
        wallBuildingId,
        recruitRequirements,
        grudgeThreshold,
    };
}

export function validateSurvivalConfig(raw) {
    if (!isPlainObject(raw)) {
        return {
            ok: false,
            reason: 'invalid-config-object',
            value: null,
            errors: [{ path: '', code: 'expected-object', message: 'survival_config 必须为 JSON 对象' }],
        };
    }

    // 未知高版本 fail-closed
    const rawVer = raw.version;
    if (!Number.isInteger(rawVer) || rawVer < 1) {
        return {
            ok: false,
            reason: 'invalid-config-version',
            value: null,
            errors: [{ path: 'version', code: 'invalid-version', message: `配置版本无效：${String(rawVer)}` }],
        };
    }
    if (rawVer > SURVIVAL_CONFIG_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-config-version',
            version: rawVer,
            value: null,
            errors: [{ path: 'version', code: 'unsupported-version', message: `遇到未知高版本 survival_config（v=${rawVer}），仅支持 v=${SURVIVAL_CONFIG_VERSION}` }],
        };
    }

    const errors = [];
    checkAllowedKeys(raw, TOP_LEVEL_KEYS, '', errors);

    const schemaVersion = raw.schemaVersion === undefined
        ? 1
        : checkNumber(raw.schemaVersion, 'schemaVersion', errors, { min: 1, max: 2, integer: true, fallback: 1 });

    const { list: resources, ids: resourceIds } = validateResources(raw.resources, errors);
    const { list: buildings, byId: buildingById } = validateBuildings(raw.buildings, resourceIds, errors);
    const lots = validateLots(raw.lots, buildingById, errors);
    const destinations = validateDestinations(raw.destinations, resourceIds, errors);
    const timeline = validateTimeline(raw.timeline, resourceIds, errors);
    const difficulty = validateDifficulty(raw.difficulty, resourceIds, errors);
    const scenarios = validateScenarios(raw.scenarios, resourceIds, errors);
    const spriteKit = validateSpriteKit(raw.spriteKit, errors);
    const rules = validateRules(raw.rules, resourceIds, errors);

    const validateNamedObjectArray = (rawList, fieldName, label) => {
        if (rawList === undefined) return undefined;
        if (!Array.isArray(rawList)) {
            addErr(errors, fieldName, 'expected-array', `${fieldName} 必须为对象数组`);
            return undefined;
        }
        const out = [];
        const seenIds = new Set();
        for (let i = 0; i < rawList.length; i += 1) {
            const item = rawList[i];
            const p = `${fieldName}[${i}]`;
            if (!isPlainObject(item)) {
                addErr(errors, p, 'expected-object', `${label}项必须为对象`);
                continue;
            }
            const id = checkText(item.id, `${p}.id`, errors, { max: 64 });
            if (id) {
                if (seenIds.has(id)) addErr(errors, `${p}.id`, 'duplicate-id', `重复的${label} ID：${id}`);
                seenIds.add(id);
            }
            const name = checkText(item.name, `${p}.name`, errors, { max: 64 });
            const nonNegative = { optional: true, min: 0 };
            if (fieldName === 'eras') {
                checkNumber(item.era, `${p}.era`, errors, { optional: true, min: 1, integer: true });
                checkNumber(item.minPowerKw, `${p}.minPowerKw`, errors, nonNegative);
                checkNumber(item.minUnlockedZones, `${p}.minUnlockedZones`, errors, nonNegative);
                if (item.daySpan !== undefined) {
                    if (!Array.isArray(item.daySpan) || item.daySpan.length !== 2) {
                        addErr(errors, `${p}.daySpan`, 'expected-array', 'daySpan 必须为起止天数数组');
                    } else {
                        item.daySpan.forEach((day, j) => checkNumber(day, `${p}.daySpan[${j}]`, errors, { min: 1, integer: true }));
                    }
                }
            } else if (Array.isArray(item.stages)) {
                item.stages.forEach((stage, j) => {
                    const s = `${p}.stages[${j}]`;
                    if (!isPlainObject(stage)) return addErr(errors, s, 'expected-object', '工程阶段必须为对象');
                    for (const key of ['buildDays', 'minPowerKw', 'minUnlockedZones']) {
                        checkNumber(stage[key], `${s}.${key}`, errors, nonNegative);
                    }
                    checkNumber(stage.minHeatCoverage, `${s}.minHeatCoverage`, errors, { ...nonNegative, max: 1 });
                    if (stage.cost !== undefined && !isPlainObject(stage.cost)) {
                        addErr(errors, `${s}.cost`, 'expected-object', '工程造价必须为资源映射');
                    } else {
                        for (const [key, amount] of Object.entries(stage.cost || {})) {
                            checkNumber(amount, `${s}.cost.${key}`, errors, { min: 0 });
                        }
                    }
                    checkNumber(stage.crisis?.wave, `${s}.crisis.wave`, errors, nonNegative);
                    checkNumber(stage.crisis?.threatPower, `${s}.crisis.threatPower`, errors, nonNegative);
                    checkNumber(stage.crisis?.ambientDrop, `${s}.crisis.ambientDrop`, errors, { optional: true });
                });
            } else if (item.stages !== undefined && !(Number.isInteger(item.stages) && item.stages > 0)) {
                addErr(errors, `${p}.stages`, 'expected-array', 'stages 必须为阶段数组或旧卡的正整数阶段数');
            }
            out.push({
                ...structuredClone(item),
                id,
                name,
            });
        }
        return out;
    };

    const eras = validateNamedObjectArray(raw.eras, 'eras', '纪元');
    const megaprojects = validateNamedObjectArray(raw.megaprojects, 'megaprojects', '奇迹工程');
    const starterMembers = [];
    if (raw.starterMembers !== undefined) {
        if (!Array.isArray(raw.starterMembers)) {
            addErr(errors, 'starterMembers', 'invalid-type', 'starterMembers 必须为数组');
        } else {
            for (let i = 0; i < raw.starterMembers.length; i += 1) {
                const item = raw.starterMembers[i];
                const p = `starterMembers[${i}]`;
                if (!isPlainObject(item)) {
                    addErr(errors, p, 'invalid-type', '初始成员条目必须为对象');
                    continue;
                }
                checkAllowedKeys(item, ['id', 'name', 'roleTitle', 'appearance', 'bio', 'recipe'], p, errors);
                const id = typeof item.id === 'string' && ID_RE.test(item.id.trim()) ? item.id.trim() : '';
                if (!id) addErr(errors, `${p}.id`, 'invalid-id', '初始成员 id 非法');
                const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 40) : '';
                if (!name) addErr(errors, `${p}.name`, 'required', '初始成员缺少 name');
                starterMembers.push({
                    id,
                    name,
                    roleTitle: typeof item.roleTitle === 'string' ? item.roleTitle.trim().slice(0, 40) : '营地同伴',
                    appearance: typeof item.appearance === 'string' ? item.appearance.trim().slice(0, 200) : '',
                    bio: typeof item.bio === 'string' ? item.bio.trim().slice(0, 200) : '',
                    ...(isPlainObject(item.recipe) ? { recipe: structuredClone(item.recipe) } : {}),
                });
            }
        }
    }

    if (errors.length > 0) {
        return {
            ok: false,
            reason: 'survival-config-invalid',
            value: null,
            errors,
        };
    }

    return {
        ok: true,
        reason: null,
        errors: [],
        value: {
            version: SURVIVAL_CONFIG_VERSION,
            schemaVersion,
            resources,
            buildings,
            lots,
            destinations,
            timeline,
            difficulty,
            scenarios,
            spriteKit,
            rules,
            ...(starterMembers.length ? { starterMembers } : {}),
            ...(eras !== undefined ? { eras } : {}),
            ...(megaprojects !== undefined ? { megaprojects } : {}),
        },
    };
}

// 供测试与平衡模拟使用的合法基准模板（运行期严禁拿它替代缺失/非法卡片配置）。
export function buildSampleSurvivalConfig() {
    return {
        version: 1,
        resources: [
            { id: 'food', name: '口粮', unit: '份', initial: 24, min: 0, allowNegative: false, maxPerTurnDelta: 15, dailyConsumePerMember: 2, icon: 'food' },
            { id: 'water', name: '净水', unit: '升', initial: 24, min: 0, allowNegative: false, maxPerTurnDelta: 15, dailyConsumePerMember: 2, icon: 'water' },
            { id: 'wood', name: '木材', unit: '根', initial: 30, min: 0, allowNegative: false, maxPerTurnDelta: 25, dailyConsumePerMember: 0, icon: 'wood' },
            { id: 'scrap', name: '废铁', unit: '块', initial: 20, min: 0, allowNegative: false, maxPerTurnDelta: 25, dailyConsumePerMember: 0, icon: 'scrap' },
            { id: 'meds', name: '药品', unit: '盒', initial: 6, min: 0, allowNegative: false, maxPerTurnDelta: 10, dailyConsumePerMember: 0, icon: 'meds' },
            { id: 'power', name: '电力', unit: '度', initial: 0, min: -10, allowNegative: true, maxPerTurnDelta: 15, dailyConsumePerMember: 0, icon: 'power' },
        ],
        buildings: [
            {
                id: 'core-fire',
                name: '营地火塘',
                category: 'facility',
                ring: 0,
                maxCount: 1,
                description: '营地核心，维系士气与基础秩序。',
                levels: [
                    { level: 1, cost: { wood: 0 }, buildDays: 0, workerSlots: 0, effects: { morale: 5, capacity: { beds: 2 } } },
                    { level: 2, cost: { wood: 15, scrap: 10 }, buildDays: 2, workerSlots: 1, effects: { morale: 10, capacity: { beds: 3 } } },
                ],
            },
            {
                id: 'tent',
                name: '帆布帐篷',
                category: 'shelter',
                description: '为幸存者提供基础床位。',
                levels: [
                    { level: 1, cost: { wood: 8 }, buildDays: 1, workerSlots: 0, effects: { capacity: { beds: 2 }, morale: 2 } },
                    { level: 2, cost: { wood: 12, scrap: 6 }, buildDays: 2, workerSlots: 0, effects: { capacity: { beds: 4 }, morale: 4 } },
                ],
            },
            {
                id: 'well',
                name: '集水井',
                category: 'production',
                ability: 'con',
                description: '每日稳定产出净水。',
                levels: [
                    { level: 1, cost: { wood: 10, scrap: 6 }, buildDays: 2, workerSlots: 2, effects: { produce: { water: 6 } } },
                    { level: 2, cost: { wood: 14, scrap: 14 }, buildDays: 2, workerSlots: 2, effects: { produce: { water: 11 } } },
                ],
            },
            {
                id: 'farm',
                name: '废土菜圃',
                category: 'production',
                ability: 'wis',
                description: '种植耐旱作物补充口粮。',
                levels: [
                    { level: 1, cost: { wood: 12, water: 4 }, buildDays: 2, workerSlots: 2, effects: { produce: { food: 6 } } },
                    { level: 2, cost: { wood: 18, scrap: 8 }, buildDays: 3, workerSlots: 3, effects: { produce: { food: 12 } } },
                ],
            },
            {
                id: 'clinic',
                name: '急救帐篷',
                category: 'medical',
                ability: 'int',
                description: '照护伤病员并减少感染恶化。',
                levels: [
                    { level: 1, cost: { wood: 10, meds: 2 }, buildDays: 2, workerSlots: 1, effects: { heal: 20, morale: 4 } },
                ],
            },
            {
                id: 'wall',
                name: '锈铁围墙',
                category: 'wall',
                maxCount: 1,
                description: '提供防御并解锁外环地块。',
                levels: [
                    { level: 1, cost: { wood: 12, scrap: 10 }, buildDays: 2, workerSlots: 1, effects: { defense: 15, unlock: { ring: 2 } } },
                    { level: 2, cost: { wood: 20, scrap: 20 }, buildDays: 3, workerSlots: 2, effects: { defense: 35, unlock: { ring: 3 } } },
                ],
            },
        ],
        lots: [
            { id: 'lot-core', ring: 0, label: '核心火塘', angle: 0, initialBuilding: { buildingId: 'core-fire', level: 1 } },
            { id: 'lot-1a', ring: 1, label: '内环东', angle: 0, initialBuilding: null },
            { id: 'lot-1b', ring: 1, label: '内环南', angle: 90, initialBuilding: null },
            { id: 'lot-1c', ring: 1, label: '内环西', angle: 180, initialBuilding: null },
            { id: 'lot-1d', ring: 1, label: '内环北', angle: 270, initialBuilding: null },
            { id: 'lot-2a', ring: 2, label: '外环东', angle: 45, initialBuilding: null },
            { id: 'lot-2b', ring: 2, label: '外环西', angle: 225, initialBuilding: null },
        ],
        destinations: [
            {
                id: 'ruined-gas',
                name: '废弃加油站',
                danger: 'low',
                travelSlots: 2,
                survivorChance: 0.3,
                description: '公路旁的锈蚀加油站，常见废铁与少量罐头。',
                lootTable: [
                    { resource: 'scrap', min: 4, max: 10, weight: 40 },
                    { resource: 'food', min: 2, max: 6, weight: 30 },
                    { resource: 'water', min: 2, max: 5, weight: 30 },
                ],
                enemyPool: ['荒原掠夺者', '游荡感染者'],
            },
            {
                id: 'old-hospital',
                name: '旧城医院',
                danger: 'high',
                travelSlots: 4,
                survivorChance: 0.35,
                description: '残留医疗物资，但游荡着危险感染者。',
                lootTable: [
                    { resource: 'meds', min: 2, max: 5, weight: 50 },
                    { resource: 'water', min: 4, max: 8, weight: 25 },
                    { resource: 'scrap', min: 5, max: 12, weight: 25 },
                ],
                enemyPool: ['变异猎手', '医院暴徒'],
            },
        ],
        timeline: [
            { id: 'tl-acid-rain', day: 4, title: '酸雨前兆', kind: 'weather', brief: '第 4 天：天空泛起灰黄，预计持续酸雨，净水设施承压。', effects: { resources: { water: -3 }, morale: -4 } },
            { id: 'tl-first-raid', day: 7, title: '先遣尸潮', kind: 'raid', brief: '第 7 天：第一波尸潮逼近外围围墙，营地进入战备。', raidStrength: 25 },
        ],
        difficulty: {
            standard: { id: 'standard', name: '标准求生', resourceMult: 1, consumeMult: 1, dangerMult: 1, moraleShift: 0, startingMorale: 60 },
            hard: { id: 'hard', name: '严酷废土', resourceMult: 0.8, consumeMult: 1.25, dangerMult: 1.3, moraleShift: -5, startingMorale: 50 },
        },
        scenarios: {
            shelter: { id: 'shelter', name: '旧火塘重启', startingMembers: 2, startingMorale: 62, startingDay: 1, unlockedRing: 1 },
        },
        spriteKit: { id: 'wasteland-v3', version: 1, fallbackMode: 'silhouette' },
        rules: {
            moraleThresholds: [
                { id: 'morale-low-warn', below: 40, title: '人心浮动', kind: 'warning', brief: '营地士气跌破 40，成员抱怨物资紧张。', workPenalty: 0.15 },
                { id: 'morale-strike', below: 20, title: '消极怠工', kind: 'strike', brief: '营地士气跌破 20，部分工人停工抗议。', moralePenalty: 3, workPenalty: 0.4 },
            ],
            randomEvents: [
                { id: 'ev-scavenge-windfall', weight: 30, title: '风沙露出的补给箱', kind: 'windfall', brief: '巡逻者在围墙外沙堆里挖出几箱未腐烂的罐头与废铁。', effects: { resources: { food: 4, scrap: 4 }, morale: 3 } },
                { id: 'ev-dust-storm', weight: 30, title: '黄沙暴', kind: 'weather', brief: '沙暴席卷营地，户外修缮受阻，士气小幅下降。', effects: { resources: { water: -2 }, morale: -4 } },
                { id: 'ev-stray-trader', weight: 20, title: '过路行商', kind: 'visitor', brief: '一名背着铁箱的行商路过营地外围，留下少量净水示好。', effects: { resources: { water: 3 }, morale: 2 } },
            ],
            randomEventChance: 0.4,
            defaultPerTurnResCap: 20,
            baseBuildPower: 1,
            wallBuildingId: 'wall',
            recruitRequirements: { minFavor: 20, minMorale: 30, requireBed: true },
            grudgeThreshold: -30,
        },
    };
}
