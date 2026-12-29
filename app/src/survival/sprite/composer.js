// 拼装立绘逐层合成器（计划第 14 节 / 支持任意 NAI & ChatGPT 多画风外置扩展套件）：
// - 完全数据驱动：优先读取套件内 `kit.style` 与部件级 `part.meta`（`anchors` / `clipMode` / `gearAnchor` / `linkedPart`），
//   向下兼容内置 `wasteland-v1` 的 `BASE_TEMPLATE_META` / `OUTFIT_TEMPLATE_META`；
// - 支持任意分辨率画布（512x640 / 768x960 / 1024x1280 等），自动按比例换算锚点；
// - 自动联动 `linkedPart`（如前发自动挂载对应 `hair_back` 后发层至素体/服装之后，且共享发色染色）；
// - 支持保线稿明度着色（`ink-preserving` / `multiply` / `source-atop` / `none`）、逐层接触阴影、开领/卷袖智能裁切、
//   女性胸型平滑曲线变形与可选整图画风色调统一（`style.toneGrade`）。

import { BASE_TEMPLATE_META, OUTFIT_TEMPLATE_META } from './kits.js';
import { isPartCompatibleWithGender, isPartCompatibleWithRig, resolvePartGender, resolvePartRig, sanitizeRecipeGender } from './recipe.js';
import { fetchAssetBlobWithMirrors, getPreloadedAssetBlob } from '../asset-preloader.js';

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function defaultCreateCanvas(width, height) {
    if (typeof OffscreenCanvas === 'function') {
        return new OffscreenCanvas(width, height);
    }
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        return c;
    }
    return null;
}

async function defaultLoadImage(url) {
    if (!url) return null;
    if (typeof createImageBitmap === 'function') {
        const cachedBlob = getPreloadedAssetBlob(url);
        if (cachedBlob) {
            return createImageBitmap(cachedBlob);
        }
        if (typeof fetch === 'function') {
            const mirrorBlob = await fetchAssetBlobWithMirrors(url);
            if (mirrorBlob) {
                return createImageBitmap(mirrorBlob);
            }
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            return createImageBitmap(blob);
        }
    }
    if (typeof Image === 'function') {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error(`image-load-failed:${url}`));
            img.src = url;
        });
    }
    throw new Error('image-loader-unavailable');
}

async function exportCanvasDataUrl(canvas) {
    if (!canvas) return '';
    if (typeof canvas.convertToBlob === 'function') {
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
        if (typeof FileReader === 'function') {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error || new Error('blob-read-failed'));
                reader.readAsDataURL(blob);
            });
        }
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            return URL.createObjectURL(blob);
        }
    }
    if (typeof canvas.toDataURL === 'function') {
        return canvas.toDataURL('image/webp', 0.92);
    }
    return '';
}

function parseHexRgb(hex) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return [
        parseInt(clean.slice(0, 2), 16) / 255,
        parseInt(clean.slice(2, 4), 16) / 255,
        parseInt(clean.slice(4, 6), 16) / 255,
    ];
}

function findKitPart(kit, layerId, partId) {
    if (!kit || !Array.isArray(kit.layers) || !layerId || !partId) return null;
    const layer = kit.layers.find((l) => l.id === layerId);
    return layer?.parts?.find((p) => p.id === partId) || null;
}

// 统一解析画风样式配置（套件自定义 style 优先，缺省回退内置废土默认配置）
function resolveKitStyle(kit, width, height) {
    const s = kit?.style && typeof kit.style === 'object' ? kit.style : {};
    const sw = width / 512;
    const sh = height / 640;
    const ref = s.referenceAnchors && typeof s.referenceAnchors === 'object' ? s.referenceAnchors : {};
    return {
        composeMode: s.composeMode === 'pixel-locked' ? 'pixel-locked' : 'legacy',
        tintMode: s.tintMode || 'ink-preserving',
        inkLumThreshold: Number.isFinite(s.inkLumThreshold) ? s.inkLumThreshold : 0.14,
        hairSourceMidtone: Number.isFinite(s.hairSourceMidtone) ? s.hairSourceMidtone : 0.53,
        outfitTintStrength: Number.isFinite(s.outfitTintStrength) ? s.outfitTintStrength : 0.48,
        shadowColor: Array.isArray(s.shadowColor) && s.shadowColor.length === 3 ? s.shadowColor : [34, 22, 18],
        shadowOpacity: Number.isFinite(s.shadowOpacity) ? s.shadowOpacity : 0.30,
        shadowBlur: Number.isFinite(s.shadowBlur) ? s.shadowBlur : 2.8,
        toneGrade: s.toneGrade || null,
        ref: {
            crownY: Number.isFinite(ref.crownY) ? ref.crownY : 92 * sh,
            foreheadW: Number.isFinite(ref.foreheadW) ? ref.foreheadW : 144 * sw,
            earW: Number.isFinite(ref.earW) ? ref.earW : 150 * sw,
            eyeY: Number.isFinite(ref.eyeY) ? ref.eyeY : 204 * sh,
            neckW: Number.isFinite(ref.neckW) ? ref.neckW : 72 * sw,
            shoulderY: Number.isFinite(ref.shoulderY) ? ref.shoulderY : 338 * sh,
            shoulderW: Number.isFinite(ref.shoulderW) ? ref.shoulderW : 306 * sw,
        },
    };
}

// 统一解析素体解剖锚点（外部套件 part.meta.anchors 优先，回退内置 BASE_TEMPLATE_META 按比例换算）
function resolveBaseMeta(kit, basePartId, width, height) {
    const part = findKitPart(kit, 'base', basePartId);
    const pm = part?.meta && typeof part.meta === 'object' ? part.meta : null;
    const builtin = BASE_TEMPLATE_META[basePartId] || null;
    if (!pm && !builtin) return null;

    const sw = width / 512;
    const sh = height / 640;
    const a = pm?.anchors || {};
    return {
        gender: resolvePartGender(part, 'base') || builtin?.gender || '',
        defaultBust: pm?.defaultBust || builtin?.defaultBust || '',
        sleeveless: pm?.sleeveless !== undefined ? Boolean(pm.sleeveless) : Boolean(builtin?.sleeveless),
        crownY: Number.isFinite(a.crownY) ? a.crownY : (builtin?.crownY ?? 92) * sh,
        foreheadW: Number.isFinite(a.foreheadW) ? a.foreheadW : (builtin?.foreheadW ?? 144) * sw,
        earW: Number.isFinite(a.earW) ? a.earW : (builtin?.earW ?? 150) * sw,
        eyeY: Number.isFinite(a.eyeY) ? a.eyeY : (builtin?.eyeY ?? 204) * sh,
        neckW: Number.isFinite(a.neckW) ? a.neckW : (builtin?.neckW ?? 72) * sw,
        shoulderY: Number.isFinite(a.shoulderY) ? a.shoulderY : (builtin?.shoulderY ?? 338) * sh,
        shoulderW: Number.isFinite(a.shoulderW) ? a.shoulderW : (builtin?.shoulderW ?? 306) * sw,
        bustY: Number.isFinite(a.bustY) ? a.bustY : 468 * sh,
    };
}

function resolveOutfitMeta(kit, outfitPartId, width, baseMeta) {
    const part = findKitPart(kit, 'outfit', outfitPartId);
    const pm = part?.meta && typeof part.meta === 'object' ? part.meta : null;
    const builtin = OUTFIT_TEMPLATE_META[outfitPartId] || null;
    const sw = width / 512;
    const baseWidthClass = pm?.baseWidthClass || builtin?.baseWidthClass || baseMeta?.gender || 'unisex';
    return {
        clipMode: pm?.clipMode || builtin?.baseClipMode || 'standard',
        bustResponsive: pm?.bustResponsive !== undefined ? Boolean(pm.bustResponsive) : Boolean(builtin?.bustResponsive),
        baseWidthClass,
        intrinsicW: Number.isFinite(pm?.intrinsicW)
            ? pm.intrinsicW
            : (builtin?.intrinsicW || (baseWidthClass === 'masc' ? 430 : 306)) * sw,
    };
}

// 在原画暖肤色范围内按 #f4dece 到目标色的通道比例着色，保留明暗与透明度。
function applySkinToneTint(tctx, width, height, hexColor, { layerId, inkLumThreshold }) {
    const rgb = parseHexRgb(hexColor);
    if (!rgb) return;
    let pixels;
    try {
        pixels = tctx.getImageData(0, 0, width, height);
    } catch { return; } // 跨域素材不可读时保留原图，不整层覆色。
    const { data } = pixels;
    const [tr, tg, tb] = rgb;
    const scaleR = tr / (244 / 255);
    const scaleG = tg / (222 / 255);
    const scaleB = tb / (206 / 255);
    const inkLo = clamp(inkLumThreshold, 0, 0.45);
    const inkSpan = Math.max(0.06, inkLo);
    const outfit = layerId === 'outfit';
    const maxS = outfit ? 0.40 : 0.52;
    // 暖肤色区 v = r，服装同时要求 v >= 0.64、r >= 0.68，按较高的下限渐入。
    const minV = outfit ? 0.68 : 0.44;

    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 2) continue;
        const r = data[i] / 255;
        const g = data[i + 1] / 255;
        const b = data[i + 2] / 255;
        // 2°..46° 仅可能在 HSV 的 r > g > b 扇区，故 v = r。
        if (r <= g || g <= b) continue;
        const v = r;
        const s = (r - b) / v;
        if (s < 0.06 || s > maxS || v < minV) continue;
        const h = 60 * (g - b) / (r - b);
        if (h <= 2 || h >= 46) continue;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const inkW = clamp((lum - inkLo) / inkSpan, 0, 1);
        if (inkW <= 0.001) continue;

        // 向色相、饱和度与明度边缘平滑衰减，避免腮红和阴影交界出现硬边。
        const edge = Math.min(1, (h - 2) / 6, (46 - h) / 6, (s - 0.06) / 0.06,
            (maxS - s) / 0.08, (v - minV) / 0.10);
        const skinW = edge * edge * (3 - 2 * edge);
        const w = skinW * inkW;
        const nr = clamp(r * scaleR, 0, 1);
        const ng = clamp(g * scaleG, 0, 1);
        const nb = clamp(b * scaleB, 0, 1);
        data[i] = Math.round((r + (nr - r) * w) * 255);
        data[i + 1] = Math.round((g + (ng - g) * w) * 255);
        data[i + 2] = Math.round((b + (nb - b) * w) * 255);
    }
    tctx.putImageData(pixels, 0, 0);
}

// 保线稿明度着色：完整保留暗线稿（按 kit.style.inkLumThreshold 适配不同 NAI/ChatGPT 线稿风格）
function applyInkPreservingTint(tctx, width, height, hexColor, {
    mode = 'hair',
    strength = 1.0,
    inkLumThreshold = 0.14,
    hairSourceMidtone = 0.53,
} = {}) {
    const rgb = parseHexRgb(hexColor);
    if (!rgb) return false;
    if (typeof tctx.getImageData !== 'function' || typeof tctx.putImageData !== 'function') {
        return false;
    }
    try {
        const imgData = tctx.getImageData(0, 0, width, height);
        const data = imgData.data;
        const [tr, tg, tb] = rgb;
        const isHair = mode === 'hair';
        const mix = clamp(strength, 0.1, 1.0);
        const inkLo = clamp(inkLumThreshold, 0, 0.45);
        const inkSpan = Math.max(0.06, inkLo);
        const midtone = clamp(hairSourceMidtone, 0.25, 0.85);

        for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 2) continue;
            const r = data[i] / 255;
            const g = data[i + 1] / 255;
            const b = data[i + 2] / 255;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            const inkW = inkLo <= 0.001 ? 1.0 : clamp((lum - inkLo) / inkSpan, 0, 1);
            if (inkW <= 0.001) continue;

            let nr;
            let ng;
            let nb;
            if (isHair) {
                const shade = clamp(lum / midtone, 0, 1.85);
                const spec = clamp((lum - (midtone + 0.09)) / 0.35, 0, 1) * 0.22;
                nr = clamp(tr * shade + spec * (1 - tr * 0.5), 0, 1);
                ng = clamp(tg * shade + spec * (1 - tg * 0.5), 0, 1);
                nb = clamp(tb * shade + spec * (1 - tb * 0.5), 0, 1);
            } else {
                const shade = clamp(lum / 0.50, 0, 1.75);
                nr = clamp(tr * shade, 0, 1);
                ng = clamp(tg * shade, 0, 1);
                nb = clamp(tb * shade, 0, 1);
            }

            const w = inkW * mix;
            data[i] = Math.round(clamp(r * (1 - w) + nr * w, 0, 1) * 255);
            data[i + 1] = Math.round(clamp(g * (1 - w) + ng * w, 0, 1) * 255);
            data[i + 2] = Math.round(clamp(b * (1 - w) + nb * w, 0, 1) * 255);
        }
        tctx.putImageData(imgData, 0, 0);
        return true;
    } catch {
        return false;
    }
}

// 可选整图画风色调统一（用于混合来源 NAI/ChatGPT 资产的最后一道光照和谐化，保线稿）
function applyFinalToneGrade(canvas, width, height, toneGrade, inkLumThreshold = 0.14) {
    if (!toneGrade || typeof toneGrade !== 'object') return;
    const sat = Number.isFinite(toneGrade.sat) ? toneGrade.sat : 1.0;
    const contrast = Number.isFinite(toneGrade.contrast) ? toneGrade.contrast : 1.0;
    const warm = Array.isArray(toneGrade.warm) && toneGrade.warm.length === 3 ? toneGrade.warm : [0, 0, 0];
    if (Math.abs(sat - 1.0) < 0.01 && Math.abs(contrast - 1.0) < 0.01 && warm[0] === 0 && warm[1] === 0 && warm[2] === 0) {
        return;
    }
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return;
    try {
        const imgData = ctx.getImageData(0, 0, width, height);
        const data = imgData.data;
        const inkCut = clamp(inkLumThreshold, 0, 0.45) * 255;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 4) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const keep = inkCut <= 1 ? 1 : clamp((lum - inkCut) / Math.max(12, inkCut), 0, 1);
            if (keep <= 0.001) continue;
            const dr = (lum + (r - lum) * sat - 128) * contrast + 128 + warm[0];
            const dg = (lum + (g - lum) * sat - 128) * contrast + 128 + warm[1];
            const db = (lum + (b - lum) * sat - 128) * contrast + 128 + warm[2];
            data[i] = Math.round(clamp(r * (1 - keep) + dr * keep, 0, 255));
            data[i + 1] = Math.round(clamp(g * (1 - keep) + dg * keep, 0, 255));
            data[i + 2] = Math.round(clamp(b * (1 - keep) + db * keep, 0, 255));
        }
        ctx.putImageData(imgData, 0, 0);
    } catch { /* ignore */ }
}

// 计算每个图层相对于当前素体的精确比例与锚点偏移（完全数据驱动 + 支持部件级微调 offsetX/Y & scaleX/Y）
function computeLayerTransform(kit, step, basePartId, body, width, height, style) {
    const partMeta = step.meta && typeof step.meta === 'object' ? step.meta : {};
    const scaleH = height / 640;
    const fineSx = Number.isFinite(partMeta.scaleX) ? partMeta.scaleX : 1.0;
    const fineSy = Number.isFinite(partMeta.scaleY) ? partMeta.scaleY : 1.0;
    const fineDx = Number.isFinite(partMeta.offsetX) ? partMeta.offsetX : 0;
    const fineDy = Number.isFinite(partMeta.offsetY) ? partMeta.offsetY : 0;

    if (style.composeMode === 'pixel-locked') {
        return { scaleX: fineSx, scaleY: fineSy, offsetX: fineDx, offsetY: fineDy, pivotY: 0 };
    }
    const baseMeta = resolveBaseMeta(kit, basePartId, width, height);
    if (!baseMeta) {
        return { scaleX: fineSx, scaleY: fineSy, offsetX: fineDx, offsetY: fineDy, pivotY: Math.round(height * 0.32) };
    }

    const { ref } = style;
    const hairDy = Math.round(baseMeta.eyeY - ref.eyeY);
    const baseHeadSx = clamp(baseMeta.foreheadW / Math.max(1, ref.foreheadW), 0.88, 1.12);
    const baseHeadSy = clamp(1.0 + (baseHeadSx - 1.0) * 0.5, 0.92, 1.08);

    if (step.layerId === 'outfit') {
        const outfitMeta = resolveOutfitMeta(kit, step.partId, width, baseMeta);
        let sx = clamp((baseMeta.shoulderW * 1.04) / Math.max(1, outfitMeta.intrinsicW), 0.78, 1.44);
        if (baseMeta.gender === 'fem' && outfitMeta.bustResponsive) {
            const bust = body?.bust || baseMeta.defaultBust || 'medium';
            if (bust === 'flat') sx *= 0.97;
            else if (bust === 'full') sx *= 1.03;
        }
        const dy = Math.round((baseMeta.shoulderY - ref.shoulderY) * 0.55 + fineDy);
        // 肩线与下摆分别锚定。窄肩只缩横向，不能把下摆也拉离底边。
        const sy = Math.max(1 + (sx - 1) * 0.28, 1 - dy / Math.max(1, height - ref.shoulderY));
        return {
            scaleX: sx * fineSx,
            scaleY: sy * fineSy,
            offsetX: fineDx,
            offsetY: dy,
            pivotY: Math.round(ref.shoulderY),
        };
    }

    if (step.layerId === 'hair' || step.layerId === 'hair_back') {
        return {
            scaleX: baseHeadSx * fineSx,
            scaleY: baseHeadSy * fineSy,
            offsetX: fineDx,
            offsetY: hairDy + fineDy,
            pivotY: Math.round(ref.eyeY),
        };
    }

    if (step.layerId === 'expression') {
        const s = clamp(baseMeta.earW / Math.max(1, ref.earW), 0.90, 1.10);
        const dy = Math.round(baseMeta.eyeY - ref.eyeY);
        return { scaleX: s * fineSx, scaleY: s * fineSy, offsetX: fineDx, offsetY: dy + fineDy, pivotY: Math.round(ref.eyeY) };
    }

    if (step.layerId === 'gear') {
        const anchor = partMeta.gearAnchor
            || (step.partId === 'glasses' ? 'eyes'
                : (step.partId === 'goggles' ? 'forehead'
                    : (step.partId === 'headset' ? 'ear_left'
                        : (step.partId === 'scarf' ? 'neck' : 'none'))));

        if (anchor === 'eyes') {
            const s = clamp(baseMeta.earW / Math.max(1, ref.earW), 0.88, 1.10);
            const dy = Math.round(baseMeta.eyeY - ref.eyeY);
            return { scaleX: s * fineSx, scaleY: s * fineSy, offsetX: fineDx, offsetY: dy + fineDy, pivotY: Math.round(ref.eyeY) };
        }
        if (anchor === 'forehead' || anchor === 'crown') {
            const s = clamp(baseMeta.foreheadW / Math.max(1, ref.foreheadW), 0.88, 1.10);
            const pY = Math.round(ref.eyeY);
            return { scaleX: s * fineSx, scaleY: s * fineSy, offsetX: fineDx, offsetY: hairDy + fineDy, pivotY: pY };
        }
        if (anchor === 'ear_left' || anchor === 'ear_right') {
            const s = clamp(baseMeta.earW / Math.max(1, ref.earW), 0.88, 1.10);
            const sign = anchor === 'ear_right' ? -1 : 1;
            const dx = Math.round(sign * (ref.earW - baseMeta.earW) * 0.45);
            const dy = Math.round(baseMeta.eyeY - ref.eyeY);
            return { scaleX: s * fineSx, scaleY: s * fineSy, offsetX: dx + fineDx, offsetY: dy + fineDy, pivotY: Math.round(ref.eyeY) };
        }
        if (anchor === 'neck') {
            const sx = clamp((baseMeta.shoulderW * 0.92) / Math.max(1, ref.shoulderW), 0.82, 1.28);
            const sy = 1.0 + (sx - 1.0) * 0.25;
            const dy = Math.round(clamp((baseMeta.shoulderY - ref.shoulderY) * 0.7, -12 * scaleH, 12 * scaleH));
            return { scaleX: sx * fineSx, scaleY: sy * fineSy, offsetX: fineDx, offsetY: dy + fineDy, pivotY: Math.round(ref.shoulderY) };
        }
        return { scaleX: fineSx, scaleY: fineSy, offsetX: fineDx, offsetY: fineDy, pivotY: Math.round(ref.eyeY) };
    }

    return { scaleX: fineSx, scaleY: fineSy, offsetX: fineDx, offsetY: fineDy, pivotY: Math.round(ref.eyeY) };
}

// 局部平滑胸部轮廓变形：保持头肩与下摆锚定，仅在胸围带平滑收窄/拓宽
function applyChestBandContour(sourceCanvas, width, height, bustDelta, createCanvas, bustCenterY = null) {
    if (!sourceCanvas || Math.abs(bustDelta) < 0.01) return sourceCanvas;
    const out = createCanvas(width, height);
    const octx = out && typeof out.getContext === 'function' ? out.getContext('2d') : null;
    if (!out || !octx) return sourceCanvas;
    octx.clearRect(0, 0, width, height);

    const center = Number.isFinite(bustCenterY) ? bustCenterY : height * (470 / 640);
    const halfBand = height * (84 / 640);
    const bandTop = Math.max(0, Math.round(center - halfBand));
    const bandBot = Math.min(height, Math.round(center + halfBand));
    const bandH = Math.max(1, bandBot - bandTop);

    octx.drawImage(sourceCanvas, 0, 0, width, bandTop, 0, 0, width, bandTop);

    const step = Math.max(2, Math.round(height / 320));
    for (let y = bandTop; y < bandBot; y += step) {
        const h = Math.min(step, bandBot - y);
        const t = (y + h * 0.5 - bandTop) / bandH;
        const env = Math.sin(Math.PI * t);
        const rowScale = 1.0 + bustDelta * (env * env);
        const dw = width * rowScale;
        const dx = (width - dw) * 0.5;
        octx.drawImage(sourceCanvas, 0, y, width, h, dx, y, dw, h);
    }

    if (bandBot < height) {
        octx.drawImage(sourceCanvas, 0, bandBot, width, height - bandBot, 0, bandBot, width, height - bandBot);
    }
    return out;
}

function resolveNeckCutY(kit, base, outfit) {
    if (kit.style?.composeMode !== 'pixel-locked' || !base) return null;
    // 旧款低领服装的实测接缝低于骨架颈线；按领口裁切，避免颈下断层。
    const y = outfit?.meta?.anchors?.neckY ?? base.meta?.anchors?.neckY ?? kit.style.referenceAnchors?.neckY;
    return Number.isFinite(y) && y > 0 ? y : null;
}

function fadeBaseBelowNeck(base, width, height, neckY) {
    const ctx = base.getContext('2d');
    const pixels = ctx.getImageData(0, 0, width, height);
    const fade = 14;
    for (let y = Math.ceil(neckY); y < height; y++) {
        const alpha = Math.max(0, 1 - (y - neckY) / fade);
        const end = (y + 1) * width * 4;
        for (let i = y * width * 4 + 3; i < end; i += 4) pixels.data[i] *= alpha;
    }
    ctx.putImageData(pixels, 0, 0);
}

// 先按真实锁骨位置落领，不放大或横向拉伸素体皮肤。每行从中轴向两侧
// 寻找领口内沿；需要时整体下移衣服，直至左右内沿都落在不透明的皮肤上。
function clipBaseCanvasForOutfit(base, outfit, width, height, anchors, mode) {
    const ctx = base.getContext('2d');
    const coat = outfit.getContext?.('2d');
    if (!ctx?.getImageData || !ctx.putImageData || !coat?.getImageData || !coat.putImageData) return;
    const cx = Math.floor(width / 2);
    const jaw = Math.max(0, Math.round((anchors.eyeY + anchors.shoulderY) / 2));
    if (jaw >= height || jaw >= anchors.shoulderY) return;
    let pixels, cloth;
    try {
        pixels = ctx.getImageData(0, 0, width, height);
        cloth = coat.getImageData(0, 0, width, height);
    } catch { return; }
    const skin = pixels.data;
    const fabric = cloth.data;
    const pad = Math.ceil(width / 192);
    const sides = [];
    let drop = 0;
    for (const dir of [-1, 1]) {
        const limit = dir < 0 ? cx : width - 1 - cx;
        // 原图颈缘有些描边与皮肤间隔 1~7px 透明像素，不能靠单点命中判断接触。
        const stop = Math.min(height, Math.ceil(anchors.shoulderY));
        const reach = new Int32Array(stop);
        for (let y = jaw; y < stop; y++) {
            let x = 0;
            while (x < limit && skin[(y * width + cx + dir * (x + 1)) * 4 + 3] >= 128) x++;
            reach[y] = x;
        }
        let widest = 0;
        let first = height;
        let sleeveEnd = height;
        const outer = new Int32Array(height);
        const inner = new Int32Array(height);
        for (let y = jaw; y < height; y++) {
            const center = (y * width + cx) * 4;
            let edge = limit;
            while (edge > 0 && fabric[center + dir * edge * 4 + 3] < 128) edge--;
            outer[y] = edge;
            if (!edge) continue;
            first = Math.min(first, y);
            let lip = 0;
            while (lip < edge && fabric[center + dir * lip * 4 + 3] < 128) lip++;
            inner[y] = lip;
            if (mode === 'rolled_sleeves' && edge >= widest) {
                widest = edge;
                sleeveEnd = y;
            }
        }
        if (first < height) sides.push({ dir, first, inner, outer, limit, sleeveEnd, reach });
    }
    // 取能同时容纳两片衣领的最小位移。任一侧若遇到轮廓凹陷，必须重新核验另一侧。
    const fits = ({ first, inner, reach }) => {
        for (let y = first; y + drop < reach.length; y++) {
            const lip = inner[y];
            if (lip && lip <= anchors.shoulderW / 2 && reach[y + drop] < lip + pad) return false;
        }
        return true;
    };
    while (!sides.every(fits)) drop++;
    if (drop) {
        // 不依赖 putImageData 的非零坐标支持，兼容简化画布。
        const start = drop * width * 4;
        fabric.set(fabric.subarray(0, fabric.length - start), start);
        fabric.fill(0, 0, start);
        coat.putImageData(cloth, 0, 0);
    }
    for (const { dir, first, inner, outer, limit, sleeveEnd, reach } of sides) {
        const stride = dir * 4;
        const tip = inner[first] + pad;
        let throat = jaw;
        for (let y = jaw; y < first + drop && y < reach.length; y++) {
            if (reach[y] < reach[throat]) throat = y;
        }
        for (let y = throat; y < height && y - drop < sleeveEnd; y++) {
            const row = y - drop;
            const center = (y * width + cx) * 4;
            const t = (y - throat) / Math.max(1, first + drop - throat);
            const edge = row < first
                ? Math.round(reach[throat] + pad + (tip - reach[throat] - pad) * t * t)
                : outer[row];
            if (!edge) continue;
            for (let x = edge + 1; x <= limit; x++) skin[center + stride * x + 3] = 0;
            if (y >= anchors.shoulderY && row >= first && mode !== 'rolled_sleeves') {
                for (let x = Math.max(inner[row], Math.round(anchors.shoulderW / 4)); x < edge; x++) {
                    const i = center + stride * x + 3;
                    if (fabric[i] < 128) skin[i] = 0;
                }
            }
        }
    }
    ctx.putImageData(pixels, 0, 0);
}

// 侧发的脸孔是按参考脸挖出的；按当前素体实际耳朵和下颌 Alpha 让侧发退到脸后。
function maskHairForFace(hair, base, width, height, anchors, linkedBack) {
    const ctx = hair.getContext('2d');
    const face = base.getContext?.('2d');
    if (!ctx?.getImageData || !ctx.putImageData || !face?.getImageData) return;
    let pixels, skin;
    try {
        pixels = ctx.getImageData(0, 0, width, height);
        skin = face.getImageData(0, 0, width, height).data;
    } catch { return; }
    const { eyeY, shoulderY } = anchors;
    const span = shoulderY - eyeY;
    const fade = Math.max(1, span * 0.10);
    const top = Math.max(0, Math.floor(eyeY - fade * 1.6));
    const bottom = Math.min(height, Math.ceil(eyeY + span * 0.78));
    for (let y = top; y < bottom; y++) {
        const lower = clamp((bottom - y) / fade, 0, 1);
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4 + 3;
            if (!pixels.data[i] || !skin[i]) continue;
            const u = Math.min(1, Math.abs(x - width / 2) / Math.max(1, anchors.foreheadW / 2));
            const brow = clamp(((y - top) / fade - 0.45 * u * u) * 4, 0, 1);
            pixels.data[i] *= 1 - lower * brow * skin[i] / 255;
        }
    }
    // 分层抠图时，前发淡出结束后有时只剩原素体的肩线残影。仅当联动后发已
    // 实际接管、且前发覆盖宽度骤降到细线量级，才移除这条残留轮廓。
    if (linkedBack?.getContext) {
        const { minY } = findContentYBounds(linkedBack, width, height);
        if (minY > eyeY && minY < height) {
            // 联动层可能另有偏移；残留描边末行以实际前发为准，而不是后发底边。
            let lastDense = height - 1;
            for (; lastDense >= minY; lastDense--) {
                const start = lastDense * width * 4;
                let count = 0;
                for (let i = start + 3; i < start + width * 4; i += 4) {
                    if (pixels.data[i] > 32) count++;
                }
                if (count >= anchors.neckW * 0.6) break;
            }
            if (lastDense >= minY && lastDense - minY < fade) {
                pixels.data.fill(0, (lastDense + 1) * width * 4);
            }
        }
    }
    ctx.putImageData(pixels, 0, 0);
}

function isHatPart(part) {
    return Boolean(part && part.meta && typeof part.meta === 'object' && part.meta.gearAnchor === 'crown');
}

function isHatGearStep(step) {
    return Boolean(step && step.meta && typeof step.meta === 'object' && step.meta.gearAnchor === 'crown');
}

// 佩戴任意帽子（gearAnchor === 'crown'）时，仅保留帽檐下方的前端刘海区域，防止头发穿模/飞出帽外
function clipHairCanvasForHat(tctx, width, height, kit, basePartId, createCanvas) {
    if (!tctx) return;
    const baseMeta = resolveBaseMeta(kit, basePartId, width, height);
    const scaleH = height / 640;
    const cx = width / 2;
    const scaleW = width / 512;
    const eyeY = baseMeta?.eyeY ?? (204 * scaleH);
    const crownY = baseMeta?.crownY ?? (92 * scaleH);
    const headH = Math.max(40 * scaleH, eyeY - crownY);
    const foreW = baseMeta?.foreheadW ?? (144 * scaleW);

    const topCenterY = Math.round(eyeY - headH * 0.38);
    const topSideY = Math.round(eyeY - headH * 0.35);
    const topHalfW = Math.round(foreW * 0.495);
    const botHalfW = Math.round(foreW * 0.475);
    const botCenterY = Math.round(eyeY + headH * 0.02);
    const botSideY = Math.round(eyeY - headH * 0.08);
    const topLeftX = Math.max(0, Math.round(cx - topHalfW));
    const topRightX = Math.min(width, Math.round(cx + topHalfW));
    const botLeftX = Math.max(0, Math.round(cx - botHalfW));
    const botRightX = Math.min(width, Math.round(cx + botHalfW));

    const mask = typeof createCanvas === 'function' ? createCanvas(width, height) : null;
    const mctx = mask && typeof mask.getContext === 'function' ? mask.getContext('2d') : null;
    const canDrawPath = Boolean(
        mctx
        && typeof mctx.beginPath === 'function'
        && typeof mctx.moveTo === 'function'
        && typeof mctx.quadraticCurveTo === 'function'
        && typeof mctx.lineTo === 'function'
        && typeof mctx.closePath === 'function'
        && typeof mctx.fill === 'function',
    );

    if (canDrawPath) {
        const feather = Math.max(1.5, Math.round(2.0 * scaleH));
        const topCtrlY = 2 * topCenterY - topSideY;
        const botCtrlY = 2 * botCenterY - botSideY;
        mctx.clearRect(0, 0, width, height);
        if (typeof mctx.save === 'function') mctx.save();
        if ('filter' in mctx) {
            mctx.filter = `blur(${feather}px)`;
        }
        mctx.fillStyle = '#ffffff';
        mctx.beginPath();
        mctx.moveTo(topLeftX, topSideY);
        mctx.quadraticCurveTo(cx, topCtrlY, topRightX, topSideY);
        mctx.lineTo(botRightX, botSideY);
        mctx.quadraticCurveTo(cx, botCtrlY, botLeftX, botSideY);
        mctx.closePath();
        mctx.fill();
        if (typeof mctx.restore === 'function') mctx.restore();

        if (typeof tctx.save === 'function') tctx.save();
        tctx.globalCompositeOperation = 'destination-in';
        tctx.globalAlpha = 1;
        tctx.drawImage(mask, 0, 0, width, height);
        if (typeof tctx.restore === 'function') tctx.restore();
        tctx.globalCompositeOperation = 'source-over';
        return;
    }

    if (typeof tctx.clearRect === 'function') {
        tctx.clearRect(0, 0, width, Math.max(0, topCenterY));
        tctx.clearRect(0, botCenterY, width, Math.max(0, height - botCenterY));
        tctx.clearRect(0, 0, topLeftX, height);
        tctx.clearRect(topRightX, 0, Math.max(0, width - topRightX), height);
    }
}

function castContactShadow(ctx, layerCanvas, width, height, createCanvas, { dy = 4, blur = 2.6, opacity = 0.28, color = [34, 22, 18] } = {}) {
    if (!ctx || !layerCanvas || opacity <= 0.005 || typeof ctx.save !== 'function') return;
    const sh = createCanvas(width, height);
    const sctx = sh && typeof sh.getContext === 'function' ? sh.getContext('2d') : null;
    if (!sh || !sctx) return;

    sctx.clearRect(0, 0, width, height);
    sctx.drawImage(layerCanvas, 0, Math.round(dy), width, height);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = `rgb(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])})`;
    sctx.fillRect(0, 0, width, height);
    sctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = opacity;
    if ('filter' in ctx && blur > 0) {
        ctx.filter = `blur(${blur}px)`;
    }
    ctx.drawImage(sh, 0, 0, width, height);
    ctx.restore();
}

function prepareLayer(img, tintColor, width, height, createCanvas, {
    kit = null,
    style = null,
    layerId = '',
    skinTint = '',
    tintAlpha = 0.28,
    scaleX = 1.0,
    scaleY = 1.0,
    offsetX = 0,
    offsetY = 0,
    pivotY = 204,
    forceCanvas = false,
    clipHairForHat = false,
    basePartId = '',
    bustDelta = 0,
    bustCenterY = null,
    shadow = null,
} = {}) {
    const hasRealDims = Boolean(img && typeof img.width === 'number' && img.width > 0);
    const needsTransform = Math.abs(scaleX - 1.0) > 0.005 || Math.abs(scaleY - 1.0) > 0.005 || Math.abs(offsetX) >= 1 || Math.abs(offsetY) >= 1;
    const needsBustWarp = Math.abs(bustDelta) >= 0.01 && hasRealDims;
    const needsShadow = Boolean(shadow) && hasRealDims;
    const needsSkinTint = skinTint && hasRealDims && style.tintMode !== 'none' && (layerId === 'base' || layerId === 'outfit');
    const needsTemp = needsSkinTint || Boolean(tintColor) || forceCanvas || clipHairForHat || needsTransform || needsBustWarp || needsShadow;

    if (!needsTemp) return img;

    const temp = createCanvas(width, height);
    const tctx = temp && typeof temp.getContext === 'function' ? temp.getContext('2d') : null;
    if (!tctx) return img;
    tctx.clearRect(0, 0, width, height);

    if (needsTransform) {
        const nw = Math.max(1, Math.round(width * scaleX));
        const nh = Math.max(1, Math.round(height * scaleY));
        const dx = Math.round((width - nw) / 2 + offsetX);
        const dy = Math.round(pivotY - pivotY * scaleY + offsetY);
        tctx.drawImage(img, dx, dy, nw, nh);
    } else {
        tctx.drawImage(img, 0, 0, width, height);
    }

    if (needsSkinTint) {
        applySkinToneTint(tctx, width, height, skinTint, { layerId, inkLumThreshold: style.inkLumThreshold });
    }
    const tintMode = style?.tintMode || 'ink-preserving';
    if (tintColor && tintMode !== 'none') {
        const isHairLayer = layerId === 'hair' || layerId === 'hair_back';
        let applied = false;
        if (hasRealDims && tintMode === 'ink-preserving') {
            applied = applyInkPreservingTint(tctx, width, height, tintColor, {
                mode: isHairLayer ? 'hair' : 'outfit',
                strength: isHairLayer ? 1.0 : (style?.outfitTintStrength ?? 0.48),
                inkLumThreshold: style?.inkLumThreshold ?? 0.14,
                hairSourceMidtone: style?.hairSourceMidtone ?? 0.53,
            });
        } else if (hasRealDims && tintMode === 'multiply') {
            tctx.globalCompositeOperation = 'multiply';
            tctx.fillStyle = tintColor;
            tctx.globalAlpha = isHairLayer ? 0.72 : (style?.outfitTintStrength ?? 0.42);
            tctx.fillRect(0, 0, width, height);
            tctx.globalCompositeOperation = 'destination-in';
            tctx.globalAlpha = 1;
            if (needsTransform) {
                const nw = Math.max(1, Math.round(width * scaleX));
                const nh = Math.max(1, Math.round(height * scaleY));
                tctx.drawImage(img, Math.round((width - nw) / 2 + offsetX), Math.round(pivotY - pivotY * scaleY + offsetY), nw, nh);
            } else {
                tctx.drawImage(img, 0, 0, width, height);
            }
            tctx.globalCompositeOperation = 'source-over';
            applied = true;
        }
        if (!applied) {
            tctx.globalCompositeOperation = 'source-atop';
            tctx.fillStyle = tintColor;
            tctx.globalAlpha = tintAlpha;
            tctx.fillRect(0, 0, width, height);
            tctx.globalAlpha = 1;
            tctx.globalCompositeOperation = 'source-over';
        }
    }

    if (clipHairForHat) {
        clipHairCanvasForHat(tctx, width, height, kit, basePartId, createCanvas);
    }

    return needsBustWarp
        ? applyChestBandContour(temp, width, height, bustDelta, createCanvas, bustCenterY)
        : temp;
}

function findContentYBounds(canvas, width, height) {
    const fallback = { minY: Math.round(height * 0.03), maxY: height - 1 };
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx || typeof ctx.getImageData !== 'function') {
        return fallback;
    }
    try {
        const data = ctx.getImageData(0, 0, width, height).data;
        const rowStride = width * 4;
        let minY = height;
        let maxY = -1;
        for (let y = 0; y < height; y += 1) {
            const rowOffset = y * rowStride;
            for (let x = 3; x < rowStride; x += 4) {
                if (data[rowOffset + x] > 10) {
                    if (y < minY) minY = y;
                    maxY = y;
                    break;
                }
            }
        }
        return { minY, maxY };
    } catch {
        return fallback;
    }
}

function applyBodyMetricsTransform(sourceCanvas, width, height, body, createCanvas) {
    if (!body || typeof body !== 'object') return sourceCanvas;
    const hKey = body.height || 'average';
    const bKey = body.build || 'average';
    if (hKey === 'average' && bKey === 'average') return sourceCanvas;

    const hScale = hKey === 'short' ? 0.93 : (hKey === 'tall' ? 1.05 : 1.0);
    // tall 不再叠加负向 hDy，避免腰部底边脱离画布底缘出现悬空平切
    const hDy = hKey === 'short' ? Math.round(height * (36 / 640)) : 0;
    const bSx = bKey === 'slim' ? 0.92 : (bKey === 'stocky' ? 1.08 : 1.0);

    const out = createCanvas(width, height);
    const octx = out && typeof out.getContext === 'function' ? out.getContext('2d') : null;
    if (!out || !octx) return sourceCanvas;
    octx.clearRect(0, 0, width, height);
    const tw = Math.round(width * hScale * bSx);
    const th = Math.round(height * hScale);
    const ox = Math.round((width - tw) / 2);
    let oy = (height - th) + hDy;
    if (hScale > 1.0) {
        const { minY, maxY } = findContentYBounds(sourceCanvas, width, height);
        // 底边贴底不悬空（即使上层服装微缩让内容 maxY 略高于画布底缘）
        if (maxY >= Math.round(height * 0.8)) {
            const flushBottomOy = Math.ceil((height - 1) - maxY * hScale);
            if (oy < flushBottomOy) oy = flushBottomOy;
        }
        // 顶部安全边距约束：杜绝高马尾/丸子头等高顶发型在 tall 档位裁顶
        if (minY < height) {
            const safeTop = Math.max(8, Math.round(height * 0.01));
            const minSafeOy = Math.ceil(safeTop - minY * hScale);
            if (oy < minSafeOy) oy = minSafeOy;
        }
    }
    octx.drawImage(sourceCanvas, ox, oy, tw, th);
    return out;
}

function resolveBustDelta(kit, basePartId, layerId, outfitPartId, body, width, height) {
    const baseMeta = resolveBaseMeta(kit, basePartId, width, height);
    if (!baseMeta || baseMeta.gender !== 'fem') return 0;
    const targetBust = body?.bust || baseMeta.defaultBust || 'medium';
    const rank = { flat: -1, medium: 0, full: 1 };
    const targetRank = rank[targetBust] ?? 0;

    if (layerId === 'base') {
        const baseRank = rank[baseMeta.defaultBust || 'medium'] ?? 0;
        const diff = targetRank - baseRank;
        return diff * 0.085;
    }

    if (layerId === 'outfit') {
        const outfitMeta = resolveOutfitMeta(kit, outfitPartId, width, baseMeta);
        if (!outfitMeta.bustResponsive) return 0;
        if (targetBust === 'flat') return -0.08;
        if (targetBust === 'full') return 0.08;
        return 0;
    }

    return 0;
}

// 规划本帧要绘制的图层序列（纯函数；自动展开 linkedPart 前后发联动，支持任意 zIndex 图层）
export function resolveComposePlan(kit, recipe, { mood = '平和', wounds = [] } = {}) {
    const diagnostics = [];
    const steps = [];
    const palette = recipe?.palette || {};

    if (!kit || !Array.isArray(kit.layers)) {
        return {
            ok: false,
            fallbackToSilhouette: true,
            silhouetteUrl: '',
            steps: [],
            diagnostics: [{ code: 'kit-missing', message: '未找到有效立绘套件' }],
        };
    }

    // 先修复前发及素体，再决定帽子裁切和联动层，避免展开旧配方中的异性后发。
    const safeRecipe = sanitizeRecipeGender(kit, recipe, null, { firstSafe: true, diagnostics });
    const rawPicks = safeRecipe?.picks || {};
    const base = findKitPart(kit, 'base', rawPicks.base);
    const baseRig = resolvePartRig(base);

    // 检测本帧是否佩戴任意帽子（gearAnchor === 'crown'）：戴帽时自动隐藏后发并把前发裁切至前端刘海区域
    const hasCrownHat = kit.style?.composeMode !== 'pixel-locked' && kit.layers.some((layer) => {
        const pid = rawPicks[layer.id];
        if (!pid) return false;
        const part = layer.parts?.find((p) => p.id === pid);
        return isHatPart(part);
    });

    // 收集已选部件声明的 linkedPart（例如前发 hair:long_wavy 自动联动后发 hair_back:long_wavy_back）
    const effectivePicks = { ...rawPicks };
    for (const layer of kit.layers) {
        const pid = rawPicks[layer.id];
        if (!pid) continue;
        const part = layer.parts?.find((p) => p.id === pid);
        const linked = part?.meta?.linkedPart;
        if (linked && typeof linked === 'object') {
            for (const [targetLayerId, targetPartId] of Object.entries(linked)) {
                if (hasCrownHat && targetLayerId === 'hair_back') continue;
                if (!effectivePicks[targetLayerId] && targetPartId) {
                    const target = findKitPart(kit, targetLayerId, targetPartId);
                    if (target && !isPartCompatibleWithGender(target, safeRecipe?.gender, targetLayerId)) {
                        diagnostics.push({ code: 'gender-mismatch', layerId: targetLayerId, partId: targetPartId, message: '已跳过性别冲突的联动部件' });
                        continue;
                    }
                    if (target && !isPartCompatibleWithRig(target, baseRig)) {
                        diagnostics.push({ code: 'rig-mismatch', layerId: targetLayerId, partId: targetPartId, message: '已跳过骨架冲突的联动部件' });
                        continue;
                    }
                    effectivePicks[targetLayerId] = targetPartId;
                }
            }
        }
    }

    const sortedLayers = [...kit.layers].sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
    let missingRequired = false;

    for (const layer of sortedLayers) {
        if (hasCrownHat && layer.id === 'hair_back' && !layer.required) {
            continue;
        }
        const partId = effectivePicks[layer.id];
        if (!partId) {
            if (layer.id === 'outfit' && resolveNeckCutY(kit, base)) continue;
            if (layer.required) {
                missingRequired = true;
                diagnostics.push({
                    code: 'required-layer-empty',
                    layerId: layer.id,
                    message: `必需层 ${layer.id} 未选择部件，回退剪影`,
                });
            }
            continue;
        }
        const part = layer.parts?.find((p) => p.id === partId);
        if (!part) {
            diagnostics.push({
                code: 'part-not-found',
                layerId: layer.id,
                partId,
                required: Boolean(layer.required),
                message: `部件 ${layer.id}:${partId} 不存在`,
            });
            if (layer.required) missingRequired = true;
            continue;
        }
        const moodSrc = mood && part.moodVariants && part.moodVariants[mood] ? part.moodVariants[mood] : '';
        const src = moodSrc || part.src || '';
        if (!src) {
            diagnostics.push({
                code: 'part-src-missing',
                layerId: layer.id,
                partId,
                required: Boolean(layer.required),
                message: `部件 ${layer.id}:${partId} 缺少图片路径`,
            });
            if (layer.required) missingRequired = true;
            continue;
        }
        const tintColor = layer.tintable
            ? (palette[layer.id] || (layer.paletteKey ? palette[layer.paletteKey] : null) || null)
            : null;
        steps.push({
            kind: 'layer',
            layerId: layer.id,
            partId: part.id,
            required: Boolean(layer.required),
            src,
            moodMatched: Boolean(moodSrc),
            tint: tintColor,
            meta: part.meta || null,
        });
    }

    if (missingRequired || steps.length === 0) {
        return {
            ok: true,
            fallbackToSilhouette: true,
            silhouetteUrl: kit.silhouetteUrl || '',
            steps: [],
            diagnostics,
        };
    }

    for (const w of Array.isArray(wounds) ? wounds : []) {
        const key = typeof w === 'string' ? w : (w?.severity || w?.kind || 'minor');
        const overlayUrl = kit.woundOverlays?.[key] || kit.woundOverlays?.minor || '';
        if (overlayUrl) {
            steps.push({
                kind: 'wound-overlay',
                wound: key,
                required: false,
                src: overlayUrl,
                tint: null,
                meta: null,
            });
        }
    }

    return {
        ok: true,
        fallbackToSilhouette: false,
        silhouetteUrl: kit.silhouetteUrl || '',
        steps,
        diagnostics,
    };
}

export async function composeSprite(kit, recipe, {
    mood = '平和',
    wounds = [],
    loadImage = defaultLoadImage,
    createCanvas = defaultCreateCanvas,
} = {}) {
    let plan = resolveComposePlan(kit, recipe, { mood, wounds });
    const diagnostics = [...plan.diagnostics];

    if (plan.fallbackToSilhouette) {
        return {
            ok: true,
            url: plan.silhouetteUrl || '',
            source: 'silhouette',
            fallback: true,
            drawnLayers: [],
            diagnostics,
        };
    }

    const width = kit.width || 512;
    const height = kit.height || 640;
    const style = resolveKitStyle(kit, width, height);
    const skinTint = recipe?.palette?.skin || '';
    const isPixelLocked = style.composeMode === 'pixel-locked';
    // 先加载帽子图：加载失败时去掉帽子重新规划，恢复后发与完整前发。
    const preloaded = new Map();
    const hatStep = !isPixelLocked && plan.steps.find((s) => isHatGearStep(s));
    if (hatStep) {
        try {
            const hatImg = await loadImage(hatStep.src);
            if (!hatImg) throw new Error('empty-image');
            preloaded.set(hatStep, hatImg);
        } catch (error) {
            diagnostics.push({
                code: 'layer-image-load-failed',
                layerId: hatStep.layerId,
                src: hatStep.src,
                required: false,
                message: String(error?.message || error),
            });
            const picks = { ...(recipe?.picks || {}) };
            delete picks[hatStep.layerId];
            plan = resolveComposePlan(kit, { ...(recipe || {}), picks }, { mood, wounds });
        }
    }

    if (kit.mode === 'single-layer' && plan.steps.length === 1 && !plan.steps[0].tint
        && !(skinTint && style.tintMode !== 'none' && ['base', 'outfit'].includes(plan.steps[0].layerId))) {
        return {
            ok: true,
            url: plan.steps[0].src,
            source: 'composed-single-layer',
            fallback: false,
            drawnLayers: [plan.steps[0].layerId],
            diagnostics,
        };
    }

    const canvas = createCanvas(width, height);
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!canvas || !ctx) {
        return {
            ok: true,
            url: plan.steps[0]?.src || plan.silhouetteUrl || '',
            source: 'composed-direct-fallback',
            fallback: false,
            drawnLayers: plan.steps.map((s) => s.layerId || s.wound),
            diagnostics,
        };
    }

    ctx.clearRect(0, 0, width, height);
    const drawnLayers = [];
    const outfitStep = plan.steps.find((s) => s.layerId === 'outfit') || null;
    const hasHatStep = !isPixelLocked && plan.steps.some((s) => isHatGearStep(s));
    const outfitPartId = outfitStep?.partId || '';
    const baseStep = plan.steps.find((s) => s.layerId === 'base');
    const basePartId = baseStep?.partId || '';
    const neckCutY = outfitStep ? resolveNeckCutY(kit, baseStep, outfitStep) : null;
    const baseMeta = isPixelLocked ? null : resolveBaseMeta(kit, basePartId, width, height);
    const clipMode = !isPixelLocked && outfitStep ? resolveOutfitMeta(kit, outfitStep.partId, width, baseMeta).clipMode : 'none';
    const scaleH = height / 640;

    // 服装只解码/变换一次，素体遮罩和最终叠加共享这一份像素；绘制仍按原 zIndex。
    let preparedOutfit = null;
    let face = null;
    let backHair = null;
    const deferOutfit = clipMode !== 'none' || neckCutY !== null;
    const prepareOrder = deferOutfit
        ? [outfitStep, ...plan.steps]
        : plan.steps;
    for (const [index, step] of prepareOrder.entries()) {
        if (hasHatStep && step.layerId === 'hair_back') continue;
        try {
            if (deferOutfit && index > 0 && step === outfitStep) {
                if (preparedOutfit) {
                    if (preparedOutfit.shadow) castContactShadow(ctx, preparedOutfit.layer, width, height, createCanvas, preparedOutfit.shadow);
                    ctx.drawImage(preparedOutfit.layer, 0, 0, width, height);
                    drawnLayers.push(step.layerId);
                }
                continue;
            }
            const img = preloaded.get(step) ?? await loadImage(step.src);
            if (!img) throw new Error('empty-image');
            const isBase = step.layerId === 'base';
            const isOutfit = step.layerId === 'outfit';
            const isHair = step.layerId === 'hair';
            const isGear = step.layerId === 'gear';

            const xf = computeLayerTransform(kit, step, basePartId, recipe?.body, width, height, style);
            const shOp = style.shadowOpacity;
            const shBlur = style.shadowBlur * scaleH;
            const shadow = shOp > 0.005
                ? (isHair
                    ? { dy: 5 * scaleH, blur: shBlur * 1.05, opacity: shOp, color: style.shadowColor }
                    : (isOutfit
                        ? { dy: 4 * scaleH, blur: shBlur * 0.9, opacity: shOp * 0.92, color: style.shadowColor }
                        : (isGear ? { dy: 3 * scaleH, blur: shBlur * 0.72, opacity: shOp * 1.05, color: style.shadowColor } : null)))
                : null;

            const layer = prepareLayer(img, step.tint, width, height, createCanvas, {
                kit,
                style,
                skinTint,
                layerId: step.layerId || '',
                tintAlpha: (isHair || step.layerId === 'hair_back') ? 0.42 : (isOutfit ? 0.24 : 0.28),
                scaleX: xf.scaleX,
                scaleY: xf.scaleY,
                offsetX: xf.offsetX,
                offsetY: xf.offsetY,
                pivotY: xf.pivotY,
                forceCanvas: (deferOutfit && (isBase || isOutfit)) || (baseMeta && (isBase || isHair)),
                clipHairForHat: isHair && hasHatStep,
                basePartId,
                bustDelta: !isPixelLocked && (isBase || isOutfit) ? resolveBustDelta(kit, basePartId, step.layerId, outfitPartId, recipe?.body, width, height) : 0,
                bustCenterY: baseMeta?.bustY ?? null,
                shadow,
            });
            if (deferOutfit && isOutfit) {
                preparedOutfit = { layer, canClip: layer !== img, shadow: img.width > 0 ? shadow : null };
                continue;
            }
            if (isBase && layer !== img && preparedOutfit?.canClip) {
                if (neckCutY !== null) fadeBaseBelowNeck(layer, width, height, neckCutY);
                else clipBaseCanvasForOutfit(layer, preparedOutfit.layer, width, height, baseMeta || style.ref, clipMode);
            }
            if (isBase && layer !== img) face = layer;
            if (step.layerId === 'hair_back') backHair = { id: step.partId, layer };
            if (isHair && layer !== img && face && baseMeta && !hasHatStep) {
                const linkedBack = step.meta?.linkedPart?.hair_back === backHair?.id ? backHair?.layer : null;
                maskHairForFace(layer, face, width, height, baseMeta, linkedBack);
            }
            if (shadow && img.width > 0) castContactShadow(ctx, layer, width, height, createCanvas, shadow);
            ctx.drawImage(layer, 0, 0, width, height);
            drawnLayers.push(step.layerId || step.wound);
        } catch (error) {
            diagnostics.push({
                code: 'layer-image-load-failed',
                layerId: step.layerId || step.wound,
                src: step.src,
                required: Boolean(step.required),
                message: String(error?.message || error),
            });
            if (step.required && !(step === outfitStep && neckCutY !== null)) {
                return {
                    ok: true,
                    url: plan.silhouetteUrl || '',
                    source: 'silhouette',
                    fallback: true,
                    drawnLayers: [],
                    diagnostics,
                };
            }
        }
    }

    if (drawnLayers.length === 0) {
        return {
            ok: true,
            url: plan.silhouetteUrl || '',
            source: 'silhouette',
            fallback: true,
            drawnLayers: [],
            diagnostics,
        };
    }

    if (style.toneGrade) {
        applyFinalToneGrade(canvas, width, height, style.toneGrade, style.inkLumThreshold);
    }

    const finalCanvas = isPixelLocked ? canvas : applyBodyMetricsTransform(canvas, width, height, recipe?.body, createCanvas);
    const url = await exportCanvasDataUrl(finalCanvas);
    return {
        ok: true,
        url: url || plan.steps[0]?.src || plan.silhouetteUrl || '',
        source: 'composed',
        fallback: false,
        drawnLayers,
        diagnostics,
    };
}
