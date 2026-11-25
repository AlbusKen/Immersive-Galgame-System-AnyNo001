// 拼装立绘套件 schema 校验器（计划第 14 节）：
// 严格校验 sprite-kit.json v1；未知字段拒收，未知高版本 fail-closed。

export const SPRITE_KIT_SCHEMA_VERSION = 1;

function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function addErr(errors, path, code, message) {
    errors.push({ path, code, message });
}

function checkKeys(obj, allowed, path, errors) {
    const set = new Set(allowed);
    for (const key of Object.keys(obj)) {
        if (!set.has(key)) addErr(errors, `${path}.${key}`, 'unknown-field', `包含未声明字段：${key}`);
    }
}

function checkId(v, path, errors) {
    if (typeof v !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(v.trim())) {
        addErr(errors, path, 'invalid-id', `ID 非法：${String(v)}`);
        return '';
    }
    return v.trim();
}

function checkStr(v, path, errors, { max = 120, optional = false, fallback = '' } = {}) {
    if (v == null) {
        if (optional) return fallback;
        addErr(errors, path, 'required-string', '必须为非空字符串');
        return fallback;
    }
    if (typeof v !== 'string') {
        addErr(errors, path, 'expected-string', '必须为字符串');
        return fallback;
    }
    const trimmed = v.trim();
    if (!optional && !trimmed) {
        addErr(errors, path, 'empty-string', '不能为空字符串');
        return fallback;
    }
    if (trimmed.length > max) {
        addErr(errors, path, 'string-too-long', `长度超过 ${max}`);
    }
    return trimmed;
}

function checkStrArray(v, path, errors, { maxItems = 64, maxLen = 64 } = {}) {
    if (v == null) return [];
    if (!Array.isArray(v)) {
        addErr(errors, path, 'expected-array', '必须为字符串数组');
        return [];
    }
    if (v.length > maxItems) addErr(errors, path, 'array-too-long', `数组长度超过 ${maxItems}`);
    const out = [];
    for (let i = 0; i < v.length; i += 1) {
        const s = checkStr(v[i], `${path}[${i}]`, errors, { max: maxLen });
        if (s) out.push(s);
    }
    return out;
}

function checkInt(v, path, errors, { min = 0, max = 10000, optional = false, fallback = 0 } = {}) {
    if (v == null) {
        if (optional) return fallback;
        addErr(errors, path, 'required-number', '必须为整数');
        return fallback;
    }
    if (typeof v !== 'number' || !Number.isInteger(v)) {
        addErr(errors, path, 'expected-integer', '必须为整数');
        return fallback;
    }
    if (v < min || v > max) {
        addErr(errors, path, 'out-of-range', `整数越界（要求 ${min}..${max}）`);
    }
    return v;
}

export function validateSpriteKit(raw) {
    const errors = [];
    if (!isPlainObject(raw)) {
        return {
            ok: false,
            reason: 'invalid-root',
            value: null,
            errors: [{ path: '$', code: 'expected-object', message: 'sprite-kit 必须为 JSON 对象' }],
        };
    }

    const version = raw.version;
    if (!Number.isInteger(version) || version < 1) {
        addErr(errors, 'version', 'invalid-version', 'version 必须为正整数');
    } else if (version > SPRITE_KIT_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-version',
            value: null,
            errors: [{ path: 'version', code: 'unsupported-version', message: `不支持高于 v${SPRITE_KIT_SCHEMA_VERSION} 的立绘套件版本（v${version}）` }],
        };
    }

    checkKeys(raw, [
        'version', 'kitId', 'kitVersion', 'name', 'mode', 'width', 'height',
        'silhouetteUrl', 'woundOverlays', 'palettes', 'layers',
    ], '$', errors);

    const kitId = checkId(raw.kitId, 'kitId', errors);
    const kitVersion = checkStr(String(raw.kitVersion ?? ''), 'kitVersion', errors, { max: 32 });
    const name = checkStr(raw.name, 'name', errors, { max: 60 });
    const mode = raw.mode == null ? 'layered' : checkStr(raw.mode, 'mode', errors, { max: 20 });
    if (mode !== 'layered' && mode !== 'single-layer') {
        addErr(errors, 'mode', 'invalid-enum', `mode 仅支持 layered 或 single-layer，实际为 ${mode}`);
    }
    const width = checkInt(raw.width, 'width', errors, { min: 64, max: 2048, optional: true, fallback: 512 });
    const height = checkInt(raw.height, 'height', errors, { min: 64, max: 2048, optional: true, fallback: 512 });
    const silhouetteUrl = checkStr(raw.silhouetteUrl, 'silhouetteUrl', errors, { max: 512, optional: true, fallback: '' });

    const woundOverlays = {};
    if (raw.woundOverlays != null) {
        if (!isPlainObject(raw.woundOverlays)) {
            addErr(errors, 'woundOverlays', 'expected-object', 'woundOverlays 必须为对象');
        } else {
            for (const [k, url] of Object.entries(raw.woundOverlays)) {
                checkId(k, `woundOverlays.${k}`, errors);
                woundOverlays[k] = checkStr(url, `woundOverlays.${k}`, errors, { max: 512 });
            }
        }
    }

    const palettes = {};
    if (raw.palettes != null) {
        if (!isPlainObject(raw.palettes)) {
            addErr(errors, 'palettes', 'expected-object', 'palettes 必须为对象');
        } else {
            for (const [slot, colors] of Object.entries(raw.palettes)) {
                checkId(slot, `palettes.${slot}`, errors);
                palettes[slot] = checkStrArray(colors, `palettes.${slot}`, errors, { maxItems: 24, maxLen: 24 });
            }
        }
    }

    const layers = [];
    const layerIds = new Set();
    const allPartRefs = new Set();
    if (!Array.isArray(raw.layers) || raw.layers.length === 0) {
        addErr(errors, 'layers', 'required-array', 'layers 必须为非空数组');
    } else {
        for (let i = 0; i < raw.layers.length; i += 1) {
            const item = raw.layers[i];
            const lp = `layers[${i}]`;
            if (!isPlainObject(item)) {
                addErr(errors, lp, 'expected-object', '图层定义必须为对象');
                continue;
            }
            checkKeys(item, ['id', 'label', 'zIndex', 'required', 'tintable', 'paletteKey', 'parts'], lp, errors);
            const id = checkId(item.id, `${lp}.id`, errors);
            if (id) {
                if (layerIds.has(id)) addErr(errors, `${lp}.id`, 'duplicate-id', `重复图层 ID：${id}`);
                layerIds.add(id);
            }
            const label = checkStr(item.label, `${lp}.label`, errors, { max: 32, optional: true, fallback: id });
            const zIndex = checkInt(item.zIndex, `${lp}.zIndex`, errors, { min: -100, max: 1000, optional: true, fallback: i * 10 });
            const required = item.required === true;
            const tintable = item.tintable === true;
            const paletteKey = checkStr(item.paletteKey, `${lp}.paletteKey`, errors, { max: 32, optional: true, fallback: '' });

            const parts = [];
            const partIds = new Set();
            if (!Array.isArray(item.parts) || item.parts.length === 0) {
                addErr(errors, `${lp}.parts`, 'required-array', '图层 parts 必须为非空数组');
            } else {
                for (let j = 0; j < item.parts.length; j += 1) {
                    const part = item.parts[j];
                    const pp = `${lp}.parts[${j}]`;
                    if (!isPlainObject(part)) {
                        addErr(errors, pp, 'expected-object', '部件定义必须为对象');
                        continue;
                    }
                    checkKeys(part, ['id', 'label', 'src', 'weight', 'keywords', 'requires', 'excludes', 'moodVariants', 'tags'], pp, errors);
                    const pId = checkId(part.id, `${pp}.id`, errors);
                    if (pId) {
                        if (partIds.has(pId)) addErr(errors, `${pp}.id`, 'duplicate-id', `图层 ${id} 下存在重复部件 ID：${pId}`);
                        partIds.add(pId);
                        allPartRefs.add(`${id}:${pId}`);
                    }
                    const pLabel = checkStr(part.label, `${pp}.label`, errors, { max: 40, optional: true, fallback: pId });
                    const src = checkStr(part.src, `${pp}.src`, errors, { max: 512, optional: true, fallback: '' });
                    const weight = checkInt(part.weight, `${pp}.weight`, errors, { min: 1, max: 1000, optional: true, fallback: 10 });
                    const keywords = checkStrArray(part.keywords, `${pp}.keywords`, errors, { maxItems: 32, maxLen: 32 });
                    const tags = checkStrArray(part.tags, `${pp}.tags`, errors, { maxItems: 32, maxLen: 32 });
                    const requires = checkStrArray(part.requires, `${pp}.requires`, errors, { maxItems: 32, maxLen: 80 });
                    const excludes = checkStrArray(part.excludes, `${pp}.excludes`, errors, { maxItems: 32, maxLen: 80 });
                    const moodVariants = {};
                    if (part.moodVariants != null) {
                        if (!isPlainObject(part.moodVariants)) {
                            addErr(errors, `${pp}.moodVariants`, 'expected-object', 'moodVariants 必须为对象');
                        } else {
                            for (const [mKey, mUrl] of Object.entries(part.moodVariants)) {
                                moodVariants[mKey] = checkStr(mUrl, `${pp}.moodVariants.${mKey}`, errors, { max: 512 });
                            }
                        }
                    }
                    parts.push({
                        id: pId,
                        label: pLabel,
                        src,
                        weight,
                        keywords,
                        tags,
                        requires,
                        excludes,
                        moodVariants,
                    });
                }
            }
            layers.push({ id, label, zIndex, required, tintable, paletteKey, parts });
        }
    }

    layers.sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));

    if (errors.length > 0) {
        return { ok: false, reason: 'schema-validation-failed', value: null, errors };
    }

    return {
        ok: true,
        reason: null,
        value: {
            version,
            kitId,
            kitVersion,
            name,
            mode,
            width,
            height,
            silhouetteUrl,
            woundOverlays,
            palettes,
            layers,
            partRefs: [...allPartRefs],
        },
        errors: [],
    };
}
