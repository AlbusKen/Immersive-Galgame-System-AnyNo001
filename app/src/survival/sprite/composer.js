// 拼装立绘逐层合成器（计划第 14 节）：
// - 使用 OffscreenCanvas（回退 HTMLCanvasElement）按 zIndex 逐层合成；
// - 支持 mood 差分替换、tint 染色与伤势 overlay 叠加；
// - 缺部件时跳过该层并记诊断；缺必需层时回退到剪影（silhouette）。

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
    if (typeof fetch === 'function' && typeof createImageBitmap === 'function') {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        return createImageBitmap(blob);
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
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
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
        return canvas.toDataURL('image/webp', 0.9);
    }
    return '';
}

function drawTintedLayer(ctx, img, tintColor, width, height, createCanvas) {
    if (!tintColor) {
        ctx.drawImage(img, 0, 0, width, height);
        return;
    }
    const temp = createCanvas(width, height);
    const tctx = temp && typeof temp.getContext === 'function' ? temp.getContext('2d') : null;
    if (!tctx) {
        ctx.drawImage(img, 0, 0, width, height);
        return;
    }
    tctx.clearRect(0, 0, width, height);
    tctx.drawImage(img, 0, 0, width, height);
    tctx.globalCompositeOperation = 'source-atop';
    tctx.fillStyle = tintColor;
    tctx.globalAlpha = 0.28;
    tctx.fillRect(0, 0, width, height);
    tctx.globalAlpha = 1;
    tctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(temp, 0, 0, width, height);
}

// 规划本帧要绘制的图层序列（纯函数，便于测试和校验必需层缺失降级）
export function resolveComposePlan(kit, recipe, { mood = '平和', wounds = [] } = {}) {
    const diagnostics = [];
    const steps = [];
    const picks = recipe?.picks || {};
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

    const sortedLayers = [...kit.layers].sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
    let missingRequired = false;

    for (const layer of sortedLayers) {
        const partId = picks[layer.id];
        if (!partId) {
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
        steps.push({
            kind: 'layer',
            layerId: layer.id,
            partId: part.id,
            required: Boolean(layer.required),
            src,
            moodMatched: Boolean(moodSrc),
            tint: layer.tintable && palette[layer.id] ? palette[layer.id] : null,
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

    // 伤势 overlay 叠层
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
    const plan = resolveComposePlan(kit, recipe, { mood, wounds });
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

    // 单层无 tint 无伤势且仅 1 步时可直接复用原图 URL（兼顾图片库1 单层过渡零额外开销）
    if (kit.mode === 'single-layer' && plan.steps.length === 1 && !plan.steps[0].tint) {
        return {
            ok: true,
            url: plan.steps[0].src,
            source: 'composed-single-layer',
            fallback: false,
            drawnLayers: [plan.steps[0].layerId],
            diagnostics,
        };
    }

    const width = kit.width || 512;
    const height = kit.height || 512;
    const canvas = createCanvas(width, height);
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!canvas || !ctx) {
        // 无 Canvas 环境（如纯 Node 单测未注入模拟画布）：降级返回首个非空层或剪影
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

    for (const step of plan.steps) {
        try {
            const img = await loadImage(step.src);
            if (!img) throw new Error('empty-image');
            drawTintedLayer(ctx, img, step.tint, width, height, createCanvas);
            drawnLayers.push(step.layerId || step.wound);
        } catch (error) {
            diagnostics.push({
                code: 'layer-image-load-failed',
                layerId: step.layerId || step.wound,
                src: step.src,
                required: Boolean(step.required),
                message: String(error?.message || error),
            });
            if (step.required) {
                return {
                    ok: true,
                    url: plan.silhouetteUrl || '',
                    source: 'silhouette',
                    fallback: true,
                    drawnLayers: [],
                    diagnostics,
                };
            }
            // 可选层加载失败直接跳过该层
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

    const url = await exportCanvasDataUrl(canvas);
    return {
        ok: true,
        url: url || plan.steps[0]?.src || plan.silhouetteUrl || '',
        source: 'composed',
        fallback: false,
        drawnLayers,
        diagnostics,
    };
}
