// 拼装立绘套件 schema 校验器（计划第 14 节 / 支持 NAI & ChatGPT 多画风外置扩展套件）：
// 严格校验 sprite-kit.json v1；未知字段拒收，未知高版本 fail-closed；
// 新增可选 `style`（画风染色/阴影/调色参数）与部件级 `meta`（解剖锚点、肩领裁切、配饰吸附、前后发联动），
// 供任意外部 NAI / ChatGPT 画风包零改代码即插即用。

export const SPRITE_KIT_SCHEMA_VERSION = 1;

const ALLOWED_TINT_MODES = new Set(['ink-preserving', 'multiply', 'source-atop', 'none']);
const ALLOWED_CLIP_MODES = new Set(['none', 'standard', 'open_collar', 'rolled_sleeves']);
const ALLOWED_GEAR_ANCHORS = new Set(['none', 'eyes', 'forehead', 'ear_left', 'ear_right', 'neck', 'crown']);
const ALLOWED_GENDERS = new Set(['fem', 'masc', 'unisex', 'neutral', '']);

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

function checkNum(v, path, errors, { min = -10000, max = 10000, optional = false, fallback = 0 } = {}) {
    if (v == null) {
        if (optional) return fallback;
        addErr(errors, path, 'required-number', '必须为数字');
        return fallback;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
        addErr(errors, path, 'expected-number', '必须为有限数字');
        return fallback;
    }
    if (v < min || v > max) {
        addErr(errors, path, 'out-of-range', `数值越界（要求 ${min}..${max}）`);
    }
    return v;
}

function checkRgbTriplet(v, path, errors, fallback) {
    if (v == null) return fallback;
    if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= -255 && n <= 255)) {
        addErr(errors, path, 'invalid-rgb', '必须为 3 元数值数组 [r, g, b]');
        return fallback;
    }
    return [v[0], v[1], v[2]];
}

function validateStyleBlock(rawStyle, errors) {
    if (rawStyle == null) return null;
    if (!isPlainObject(rawStyle)) {
        addErr(errors, 'style', 'expected-object', 'style 必须为对象');
        return null;
    }
    checkKeys(rawStyle, [
        'artStyle', 'generator', 'tintMode', 'inkLumThreshold', 'hairSourceMidtone',
        'outfitTintStrength', 'shadowColor', 'shadowOpacity', 'shadowBlur',
        'referenceAnchors', 'toneGrade', 'composeMode',
    ], 'style', errors);

    const composeMode = checkStr(rawStyle.composeMode, 'style.composeMode', errors, { optional: true, fallback: 'legacy' });
    if (composeMode !== 'legacy' && composeMode !== 'pixel-locked') {
        addErr(errors, 'style.composeMode', 'invalid-enum', `不支持的 composeMode：${composeMode}`);
    }
    const tintMode = checkStr(rawStyle.tintMode, 'style.tintMode', errors, { max: 24, optional: true, fallback: 'ink-preserving' });
    if (tintMode && !ALLOWED_TINT_MODES.has(tintMode)) {
        addErr(errors, 'style.tintMode', 'invalid-enum', `不支持的 tintMode：${tintMode}`);
    }

    let referenceAnchors = null;
    if (rawStyle.referenceAnchors != null) {
        if (!isPlainObject(rawStyle.referenceAnchors)) {
            addErr(errors, 'style.referenceAnchors', 'expected-object', 'referenceAnchors 必须为对象');
        } else {
            checkKeys(rawStyle.referenceAnchors, ['crownY', 'foreheadW', 'earW', 'eyeY', 'neckW', 'shoulderY', 'shoulderW'], 'style.referenceAnchors', errors);
            referenceAnchors = {};
            for (const k of ['crownY', 'foreheadW', 'earW', 'eyeY', 'neckW', 'shoulderY', 'shoulderW']) {
                if (rawStyle.referenceAnchors[k] != null) {
                    referenceAnchors[k] = checkNum(rawStyle.referenceAnchors[k], `style.referenceAnchors.${k}`, errors, { min: 1, max: 4096 });
                }
            }
        }
    }

    let toneGrade = null;
    if (rawStyle.toneGrade != null) {
        if (!isPlainObject(rawStyle.toneGrade)) {
            addErr(errors, 'style.toneGrade', 'expected-object', 'toneGrade 必须为对象');
        } else {
            checkKeys(rawStyle.toneGrade, ['sat', 'contrast', 'warm'], 'style.toneGrade', errors);
            toneGrade = {
                sat: checkNum(rawStyle.toneGrade.sat, 'style.toneGrade.sat', errors, { min: 0.2, max: 2.0, optional: true, fallback: 1.0 }),
                contrast: checkNum(rawStyle.toneGrade.contrast, 'style.toneGrade.contrast', errors, { min: 0.5, max: 1.8, optional: true, fallback: 1.0 }),
                warm: checkRgbTriplet(rawStyle.toneGrade.warm, 'style.toneGrade.warm', errors, [0, 0, 0]),
            };
        }
    }

    return {
        artStyle: checkStr(rawStyle.artStyle, 'style.artStyle', errors, { max: 48, optional: true, fallback: '' }),
        generator: checkStr(rawStyle.generator, 'style.generator', errors, { max: 48, optional: true, fallback: '' }),
        composeMode,
        tintMode: tintMode || 'ink-preserving',
        inkLumThreshold: checkNum(rawStyle.inkLumThreshold, 'style.inkLumThreshold', errors, { min: 0, max: 0.45, optional: true, fallback: 0.14 }),
        hairSourceMidtone: checkNum(rawStyle.hairSourceMidtone, 'style.hairSourceMidtone', errors, { min: 0.2, max: 0.85, optional: true, fallback: 0.53 }),
        outfitTintStrength: checkNum(rawStyle.outfitTintStrength, 'style.outfitTintStrength', errors, { min: 0, max: 1, optional: true, fallback: 0.48 }),
        shadowColor: checkRgbTriplet(rawStyle.shadowColor, 'style.shadowColor', errors, [34, 22, 18]),
        shadowOpacity: checkNum(rawStyle.shadowOpacity, 'style.shadowOpacity', errors, { min: 0, max: 0.75, optional: true, fallback: 0.30 }),
        shadowBlur: checkNum(rawStyle.shadowBlur, 'style.shadowBlur', errors, { min: 0, max: 16, optional: true, fallback: 2.8 }),
        ...(referenceAnchors ? { referenceAnchors } : {}),
        ...(toneGrade ? { toneGrade } : {}),
    };
}

function validatePartMeta(rawMeta, path, errors) {
    if (rawMeta == null) return null;
    if (!isPlainObject(rawMeta)) {
        addErr(errors, path, 'expected-object', 'part.meta 必须为对象');
        return null;
    }
    checkKeys(rawMeta, [
        'gender', 'rig', 'shortLabel', 'ageGroup', 'faceShape', 'bustLabel',
        'defaultHeight', 'defaultBuild', 'defaultBust', 'sleeveless',
        'anchors', 'intrinsicW', 'clipMode', 'bustResponsive', 'baseWidthClass',
        'gearAnchor', 'linkedPart', 'recommended', 'offsetX', 'offsetY', 'scaleX', 'scaleY',
    ], path, errors);

    const out = {};
    if (rawMeta.rig != null) out.rig = checkStr(rawMeta.rig, `${path}.rig`, errors, { max: 32, optional: true });
    if (rawMeta.gender != null) {
        const g = checkStr(rawMeta.gender, `${path}.gender`, errors, { max: 16, optional: true, fallback: '' });
        if (!ALLOWED_GENDERS.has(g)) addErr(errors, `${path}.gender`, 'invalid-enum', `无效 gender：${g}`);
        out.gender = g;
    }
    for (const sk of ['shortLabel', 'ageGroup', 'faceShape', 'bustLabel', 'defaultHeight', 'defaultBuild', 'defaultBust', 'baseWidthClass']) {
        if (rawMeta[sk] != null) out[sk] = checkStr(rawMeta[sk], `${path}.${sk}`, errors, { max: 48, optional: true, fallback: '' });
    }
    if (rawMeta.sleeveless != null) out.sleeveless = Boolean(rawMeta.sleeveless);
    if (rawMeta.bustResponsive != null) out.bustResponsive = Boolean(rawMeta.bustResponsive);
    if (rawMeta.intrinsicW != null) out.intrinsicW = checkNum(rawMeta.intrinsicW, `${path}.intrinsicW`, errors, { min: 16, max: 4096 });
    if (rawMeta.clipMode != null) {
        const cm = checkStr(rawMeta.clipMode, `${path}.clipMode`, errors, { max: 24 });
        if (cm && !ALLOWED_CLIP_MODES.has(cm)) addErr(errors, `${path}.clipMode`, 'invalid-enum', `无效 clipMode：${cm}`);
        out.clipMode = cm;
    }
    if (rawMeta.gearAnchor != null) {
        const ga = checkStr(rawMeta.gearAnchor, `${path}.gearAnchor`, errors, { max: 24 });
        if (ga && !ALLOWED_GEAR_ANCHORS.has(ga)) addErr(errors, `${path}.gearAnchor`, 'invalid-enum', `无效 gearAnchor：${ga}`);
        out.gearAnchor = ga;
    }
    for (const nk of ['offsetX', 'offsetY']) {
        if (rawMeta[nk] != null) out[nk] = checkNum(rawMeta[nk], `${path}.${nk}`, errors, { min: -512, max: 512 });
    }
    for (const sck of ['scaleX', 'scaleY']) {
        if (rawMeta[sck] != null) out[sck] = checkNum(rawMeta[sck], `${path}.${sck}`, errors, { min: 0.4, max: 2.0 });
    }
    if (rawMeta.anchors != null) {
        if (!isPlainObject(rawMeta.anchors)) {
            addErr(errors, `${path}.anchors`, 'expected-object', 'anchors 必须为对象');
        } else {
            checkKeys(rawMeta.anchors, ['crownY', 'foreheadW', 'earW', 'eyeY', 'neckW', 'shoulderY', 'shoulderW', 'bustY'], `${path}.anchors`, errors);
            out.anchors = {};
            for (const ak of ['crownY', 'foreheadW', 'earW', 'eyeY', 'neckW', 'shoulderY', 'shoulderW', 'bustY']) {
                if (rawMeta.anchors[ak] != null) {
                    out.anchors[ak] = checkNum(rawMeta.anchors[ak], `${path}.anchors.${ak}`, errors, { min: 0, max: 4096 });
                }
            }
        }
    }
    if (rawMeta.linkedPart != null) {
        if (!isPlainObject(rawMeta.linkedPart)) {
            addErr(errors, `${path}.linkedPart`, 'expected-object', 'linkedPart 必须为 { layerId: partId } 对象');
        } else {
            out.linkedPart = {};
            for (const [lk, pv] of Object.entries(rawMeta.linkedPart)) {
                const lId = checkId(lk, `${path}.linkedPart.${lk}`, errors);
                const pId = checkId(pv, `${path}.linkedPart.${lk}`, errors);
                if (lId && pId) out.linkedPart[lId] = pId;
            }
        }
    }
    if (rawMeta.recommended != null) {
        if (!isPlainObject(rawMeta.recommended)) {
            addErr(errors, `${path}.recommended`, 'expected-object', 'recommended 必须为对象');
        } else {
            out.recommended = {};
            for (const [lk, arr] of Object.entries(rawMeta.recommended)) {
                const lId = checkId(lk, `${path}.recommended.${lk}`, errors);
                if (lId) out.recommended[lId] = checkStrArray(arr, `${path}.recommended.${lk}`, errors, { maxItems: 16, maxLen: 64 });
            }
        }
    }
    return out;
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
        'version', 'kitId', 'kitVersion', 'name', 'description', 'mode', 'width', 'height',
        'silhouetteUrl', 'woundOverlays', 'palettes', 'style', 'layers',
    ], '$', errors);

    const kitId = checkId(raw.kitId, 'kitId', errors);
    const kitVersion = checkStr(String(raw.kitVersion ?? ''), 'kitVersion', errors, { max: 32 });
    const name = checkStr(raw.name, 'name', errors, { max: 60 });
    const description = checkStr(raw.description, 'description', errors, { max: 200, optional: true, fallback: '' });
    const mode = raw.mode == null ? 'layered' : checkStr(raw.mode, 'mode', errors, { max: 20 });
    if (mode !== 'layered' && mode !== 'single-layer') {
        addErr(errors, 'mode', 'invalid-enum', `mode 仅支持 layered 或 single-layer，实际为 ${mode}`);
    }
    const width = checkInt(raw.width, 'width', errors, { min: 64, max: 4096, optional: true, fallback: 512 });
    const height = checkInt(raw.height, 'height', errors, { min: 64, max: 4096, optional: true, fallback: 640 });
    const silhouetteUrl = checkStr(raw.silhouetteUrl, 'silhouetteUrl', errors, { max: 1024, optional: true, fallback: '' });
    const style = validateStyleBlock(raw.style, errors);

    const woundOverlays = {};
    if (raw.woundOverlays != null) {
        if (!isPlainObject(raw.woundOverlays)) {
            addErr(errors, 'woundOverlays', 'expected-object', 'woundOverlays 必须为对象');
        } else {
            for (const [k, url] of Object.entries(raw.woundOverlays)) {
                checkId(k, `woundOverlays.${k}`, errors);
                woundOverlays[k] = checkStr(url, `woundOverlays.${k}`, errors, { max: 1024 });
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
            checkKeys(item, ['id', 'label', 'zIndex', 'required', 'tintable', 'paletteKey', 'hiddenInUi', 'parts'], lp, errors);
            const id = checkId(item.id, `${lp}.id`, errors);
            if (id) {
                if (layerIds.has(id)) addErr(errors, `${lp}.id`, 'duplicate-id', `重复图层 ID：${id}`);
                layerIds.add(id);
            }
            const label = checkStr(item.label, `${lp}.label`, errors, { max: 32, optional: true, fallback: id });
            const zIndex = checkInt(item.zIndex, `${lp}.zIndex`, errors, { min: -100, max: 1000, optional: true, fallback: i * 10 });
            const required = item.required === true;
            const tintable = item.tintable === true;
            const hiddenInUi = item.hiddenInUi === true;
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
                    checkKeys(part, ['id', 'label', 'src', 'weight', 'keywords', 'requires', 'excludes', 'moodVariants', 'tags', 'meta'], pp, errors);
                    const pId = checkId(part.id, `${pp}.id`, errors);
                    if (pId) {
                        if (partIds.has(pId)) addErr(errors, `${pp}.id`, 'duplicate-id', `图层 ${id} 下存在重复部件 ID：${pId}`);
                        partIds.add(pId);
                        allPartRefs.add(`${id}:${pId}`);
                    }
                    const pLabel = checkStr(part.label, `${pp}.label`, errors, { max: 48, optional: true, fallback: pId });
                    const src = checkStr(part.src, `${pp}.src`, errors, { max: 1024, optional: true, fallback: '' });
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
                                moodVariants[mKey] = checkStr(mUrl, `${pp}.moodVariants.${mKey}`, errors, { max: 1024 });
                            }
                        }
                    }
                    const meta = validatePartMeta(part.meta, `${pp}.meta`, errors);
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
                        ...(meta ? { meta } : {}),
                    });
                }
            }
            layers.push({ id, label, zIndex, required, tintable, ...(hiddenInUi ? { hiddenInUi: true } : {}), paletteKey, parts });
        }
    }

    layers.sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));

    // 旧外部包可能只在素体推荐表中声明配套前发。仅继承明确且唯一的推荐性别，
    // 不把缺失标注或存在冲突的发型默认视为通用款。
    const bases = layers.find((l) => l.id === 'base')?.parts || [];
    const hair = layers.find((l) => l.id === 'hair')?.parts || [];
    for (const part of hair) {
        if (part.meta?.gender || part.tags.length) continue;
        const recommendedBy = bases.filter((base) => base.meta?.recommended?.hair?.includes(part.id));
        const genders = new Set(recommendedBy.map((base) => base.meta.gender));
        const gender = recommendedBy[0]?.meta.gender;
        if (genders.size === 1 && (gender === 'fem' || gender === 'masc')) {
            part.meta = { ...part.meta, gender };
        }
    }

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
            ...(description ? { description } : {}),
            mode,
            width,
            height,
            silhouetteUrl,
            woundOverlays,
            palettes,
            ...(style ? { style } : {}),
            layers,
            partRefs: [...allPartRefs],
        },
        errors: [],
    };
}
