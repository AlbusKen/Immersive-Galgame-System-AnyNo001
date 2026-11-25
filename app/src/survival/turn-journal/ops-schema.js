// 回合日志 ops v1 判别联合 schema 校验。
// 覆盖设计 7.2 节全部 op；严格校验 v === 1，未知高版本 fail-closed，未知字段一律拒收。

export const OP_SCHEMA_VERSION = 1;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value, maxLen = 256) {
    return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen;
}

function isOptionalString(value, maxLen = 512) {
    return value === undefined || (typeof value === 'string' && value.length <= maxLen);
}

function isPosInt(value, min = 1, max = Number.MAX_SAFE_INTEGER) {
    return Number.isInteger(value) && value >= min && value <= max;
}

function isStringArray(value, { min = 0, max = 64 } = {}) {
    return Array.isArray(value)
        && value.length >= min
        && value.length <= max
        && value.every((item) => isNonEmptyString(item, 128));
}

function isRecipeShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['kitId', 'kitVersion', 'seed', 'picks', 'palette']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (!isNonEmptyString(value.kitId, 64)) return false;
    if (value.kitVersion !== undefined && !isNonEmptyString(String(value.kitVersion), 32)) return false;
    if (value.seed !== undefined && !isNonEmptyString(String(value.seed), 128)) return false;
    if (!isPlainObject(value.picks)) return false;
    if (value.palette !== undefined && !isPlainObject(value.palette)) return false;
    return true;
}

function isResourceMap(value) {
    if (!isPlainObject(value)) return false;
    const entries = Object.entries(value);
    if (!entries.length) return false;
    return entries.every(([k, v]) => isNonEmptyString(k, 64) && typeof v === 'number' && Number.isFinite(v) && v > 0);
}

const OP_SPECS = Object.freeze({
    start: {
        allowed: ['v', 'op', 'scenario', 'difficulty', 'seed'],
        validate(raw) {
            if (!isNonEmptyString(raw.scenario, 64)) return 'scenario';
            if (!isNonEmptyString(raw.difficulty, 64)) return 'difficulty';
            if (!isNonEmptyString(String(raw.seed ?? ''), 128)) return 'seed';
            return null;
        },
    },
    clock: {
        allowed: ['v', 'op', 'advance', 'reason'],
        validate(raw) {
            if (!isPosInt(raw.advance, 1, 4)) return 'advance';
            if (!isOptionalString(raw.reason, 120)) return 'reason';
            return null;
        },
    },
    'build-start': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (raw.level !== undefined && !isPosInt(raw.level, 1, 10)) return 'level';
            return null;
        },
    },
    'build-cancel': {
        allowed: ['v', 'op', 'lotId', 'buildingId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            return null;
        },
    },
    'build-upgrade': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (!isPosInt(raw.level, 2, 10)) return 'level';
            return null;
        },
    },
    assign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    unassign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (raw.post !== undefined && !isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    'survivor-meet': {
        allowed: ['v', 'op', 'survivorId', 'name', 'recipe'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.name, 64)) return 'name';
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    recruit: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    expel: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    attack: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    'expedition-depart': {
        allowed: ['v', 'op', 'expId', 'leader', 'squad', 'destId'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.leader, 64)) return 'leader';
            if (!isStringArray(raw.squad, { min: 0, max: 12 })) return 'squad';
            if (!isNonEmptyString(raw.destId, 64)) return 'destId';
            return null;
        },
    },
    'expedition-choice': {
        allowed: ['v', 'op', 'expId', 'index', 'choice'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index > 64) return 'index';
            if (!isNonEmptyString(raw.choice, 64)) return 'choice';
            return null;
        },
    },
    'combat-report': {
        allowed: ['v', 'op', 'combatId', 'reportId', 'outcome', 'used', 'wounds', 'growth'],
        validate(raw) {
            if (!isNonEmptyString(raw.combatId, 128)) return 'combatId';
            if (!isNonEmptyString(raw.reportId, 128)) return 'reportId';
            if (!['victory', 'defeat', 'flee', 'draw', 'cancelled'].includes(raw.outcome)) return 'outcome';
            if (raw.used !== undefined && !Array.isArray(raw.used)) return 'used';
            if (raw.wounds !== undefined && !Array.isArray(raw.wounds) && !isPlainObject(raw.wounds)) return 'wounds';
            if (raw.growth !== undefined && !Array.isArray(raw.growth) && !isPlainObject(raw.growth)) return 'growth';
            return null;
        },
    },
    'combat-panel': {
        allowed: ['v', 'op', 'kind', 'table', 'entry', 'entries', 'note', 'messageId'],
        validate(raw) {
            if (!isNonEmptyString(raw.kind, 64)) return 'kind';
            if (raw.table !== undefined && !isNonEmptyString(raw.table, 64)) return 'table';
            if (raw.entry !== undefined && !isPlainObject(raw.entry)) return 'entry';
            if (raw.entries !== undefined && (!Array.isArray(raw.entries) || !raw.entries.every(isPlainObject))) return 'entries';
            if (raw.note !== undefined && !isNonEmptyString(raw.note, 160)) return 'note';
            if (raw.messageId !== undefined && raw.messageId !== null && !Number.isInteger(raw.messageId) && !isNonEmptyString(String(raw.messageId), 64)) {
                return 'messageId';
            }
            return null;
        },
    },
    'recipe-edit': {
        allowed: ['v', 'op', 'survivorId', 'recipe'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    trade: {
        allowed: ['v', 'op', 'give', 'take', 'partner'],
        validate(raw) {
            if (!isResourceMap(raw.give)) return 'give';
            if (!isResourceMap(raw.take)) return 'take';
            if (!isNonEmptyString(raw.partner, 64)) return 'partner';
            return null;
        },
    },
    edict: {
        allowed: ['v', 'op', 'edictId'],
        validate(raw) {
            if (!['none', 'overtime', 'rest_ration'].includes(raw.edictId)) return 'edictId';
            return null;
        },
    },
    'raid-respond': {
        allowed: ['v', 'op', 'raidId', 'mode', 'combatId'],
        validate(raw) {
            if (!isNonEmptyString(raw.raidId, 64)) return 'raidId';
            if (!['defend-auto', 'fight-in-person'].includes(raw.mode)) return 'mode';
            if (raw.combatId !== undefined && !isNonEmptyString(raw.combatId, 128)) return 'combatId';
            return null;
        },
    },
});

export const SUPPORTED_OPS = Object.freeze(Object.keys(OP_SPECS));

export function validateOp(raw) {
    if (!isPlainObject(raw)) {
        return { ok: false, reason: 'invalid-op-object', message: 'op 必须为普通对象。' };
    }
    const version = raw.v;
    if (!Number.isInteger(version) || version < 1) {
        return { ok: false, reason: 'invalid-op-version', message: `op 版本无效：${String(version)}` };
    }
    if (version > OP_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-op-version',
            version,
            message: `遇到未知高版本 op（v=${version}），仅支持 v=${OP_SCHEMA_VERSION}。`,
        };
    }

    const opName = typeof raw.op === 'string' ? raw.op.trim() : '';
    const spec = Object.prototype.hasOwnProperty.call(OP_SPECS, opName) ? OP_SPECS[opName] : null;
    if (!spec) {
        return { ok: false, reason: 'unknown-op', op: opName, message: `未知的 op 类型：${opName || '(空)'}` };
    }

    const allowedSet = new Set(spec.allowed);
    for (const key of Object.keys(raw)) {
        if (!allowedSet.has(key)) {
            return {
                ok: false,
                reason: 'unknown-field',
                op: opName,
                field: key,
                message: `op(${opName}) 包含未授权未知字段：${key}`,
            };
        }
    }

    const badField = spec.validate(raw);
    if (badField) {
        return {
            ok: false,
            reason: 'invalid-field-value',
            op: opName,
            field: badField,
            message: `op(${opName}) 字段 ${badField} 取值非法。`,
        };
    }

    return {
        ok: true,
        value: structuredClone(raw),
    };
}

export function validateOps(ops) {
    if (!Array.isArray(ops)) {
        return { ok: false, valid: [], rejected: [{ index: -1, reason: 'invalid-ops-list', message: 'ops 必须为数组。' }], hasUnsupportedVersion: false };
    }
    const valid = [];
    const rejected = [];
    let hasUnsupportedVersion = false;
    ops.forEach((raw, index) => {
        const res = validateOp(raw);
        if (res.ok) {
            valid.push(res.value);
        } else {
            if (res.reason === 'unsupported-op-version') hasUnsupportedVersion = true;
            rejected.push({ index, raw, ...res });
        }
    });
    return {
        ok: rejected.length === 0,
        valid,
        rejected,
        hasUnsupportedVersion,
    };
}
