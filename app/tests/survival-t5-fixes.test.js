import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { JSDOM } from 'jsdom';

import { bootstrapIGS, SURVIVAL_DEFAULT_SPRITE_SCALE } from '../src/core/bootstrap-survival.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { composeSprite } from '../src/survival/sprite/composer.js';
import { buildWastelandV2Kit } from '../src/survival/sprite/kits.js';
import { buildTitleScreenModel, createTitleGate, renderTitleScreen } from '../src/visual/igs-ui/title-screen.js';
import { toCurrentReaderMessage } from '../src/survival/logical-message-view.js';
import { createZeroLayerMessageHost } from '../src/survival/zero-layer-message-host.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ASSETS_DIR = path.resolve(__dirname, '../assets/survival-sprite-v2');

// Minimal RGBA pixel canvas backed by Uint8ClampedArray for real PNG pixel assertions in Node.
function createRgbaCanvas(width, height) {
    const data = new Uint8ClampedArray(width * height * 4);
    const canvas = {
        width,
        height,
        _data: data,
        getContext() {
            return {
                globalCompositeOperation: 'source-over',
                globalAlpha: 1,
                fillStyle: '',
                clearRect(x = 0, y = 0, w = width, h = height) {
                    const x0 = Math.max(0, Math.floor(x));
                    const y0 = Math.max(0, Math.floor(y));
                    const x1 = Math.min(width, Math.ceil(x + w));
                    const y1 = Math.min(height, Math.ceil(y + h));
                    for (let row = y0; row < y1; row += 1) {
                        data.fill(0, (row * width + x0) * 4, (row * width + x1) * 4);
                    }
                },
                fillRect() {},
                save() {},
                restore() {},
                getImageData(sx = 0, sy = 0, sw = width, sh = height) {
                    if (sx === 0 && sy === 0 && sw === width && sh === height) {
                        return { width, height, data: new Uint8ClampedArray(data) };
                    }
                    const out = new Uint8ClampedArray(sw * sh * 4);
                    for (let row = 0; row < sh; row += 1) {
                        const srcOff = ((sy + row) * width + sx) * 4;
                        out.set(data.subarray(srcOff, srcOff + sw * 4), row * sw * 4);
                    }
                    return { width: sw, height: sh, data: out };
                },
                putImageData(imgData) {
                    data.set(imgData.data);
                },
                drawImage(src, ...args) {
                    if (!src || !src._data) return;
                    const sw = src.width;
                    const sh = src.height;
                    let sx = 0, sy = 0, sWidth = sw, sHeight = sh;
                    let dx = 0, dy = 0, dWidth = sw, dHeight = sh;
                    if (args.length === 2) {
                        [dx, dy] = args;
                    } else if (args.length === 4) {
                        [dx, dy, dWidth, dHeight] = args;
                    } else if (args.length === 8) {
                        [sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight] = args;
                    }
                    const dstX0 = Math.max(0, Math.floor(dx));
                    const dstY0 = Math.max(0, Math.floor(dy));
                    const dstX1 = Math.min(width, Math.ceil(dx + dWidth));
                    const dstY1 = Math.min(height, Math.ceil(dy + dHeight));
                    const scaleX = sWidth / Math.max(1, dWidth);
                    const scaleY = sHeight / Math.max(1, dHeight);
                    for (let y = dstY0; y < dstY1; y += 1) {
                        const srcY = Math.min(sh - 1, Math.max(0, Math.floor(sy + (y - dy) * scaleY)));
                        for (let x = dstX0; x < dstX1; x += 1) {
                            const srcX = Math.min(sw - 1, Math.max(0, Math.floor(sx + (x - dx) * scaleX)));
                            const si = (srcY * sw + srcX) * 4;
                            const sa = src._data[si + 3];
                            if (sa === 0) continue;
                            const di = (y * width + x) * 4;
                            const a = sa / 255;
                            const da = data[di + 3] / 255;
                            const outA = a + da * (1 - a);
                            if (outA <= 0) continue;
                            data[di] = Math.round((src._data[si] * a + data[di] * da * (1 - a)) / outA);
                            data[di + 1] = Math.round((src._data[si + 1] * a + data[di + 1] * da * (1 - a)) / outA);
                            data[di + 2] = Math.round((src._data[si + 2] * a + data[di + 2] * da * (1 - a)) / outA);
                            data[di + 3] = Math.round(outA * 255);
                        }
                    }
                },
            };
        },
        toDataURL() {
            return 'data:image/png;base64,RGBA';
        },
    };
    return canvas;
}

async function loadRealV2Image(url) {
    const rel = String(url || '').split('survival-sprite-v2/')[1];
    const absPath = path.join(V2_ASSETS_DIR, rel);
    const { data, info } = await sharp(absPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return {
        width: info.width,
        height: info.height,
        _data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    };
}

function measureAlphaYBounds(rgbaCanvas, alphaThreshold = 10) {
    const { width, height, _data: data } = rgbaCanvas;
    let minY = height;
    let maxY = -1;
    for (let y = 0; y < height; y += 1) {
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x += 1) {
            if (data[rowOff + x * 4 + 3] > alphaThreshold) {
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                break;
            }
        }
    }
    return { minY, maxY };
}

test('real v2 collars meet both neck edges, keep ears, hide broad shoulders and reach the bottom', async () => {
    const kit = buildWastelandV2Kit();
    // Isolate the actual base/outfit alpha: hair and cast shadows must not conceal seams.
    kit.layers = kit.layers.filter(l => ['base', 'outfit'].includes(l.id));
    kit.style.shadowOpacity = 0;
    const { width, height } = kit;
    const cx = width / 2;
    for (const [base, outfit] of [
        ['fem_mature_full', 'raider_armor'], ['masc_elder_sage', 'engineer'],
        ['fem_petite_flat', 'priest_robe'], ['youth_slim', 'medic'],
        ['fem_young', 'mechanic_jumpsuit'], ['masc_broad', 'scout'],
    ]) {
        let output;
        const layers = [];
        const result = await composeSprite(kit, { picks: { base, outfit } }, {
            loadImage: loadRealV2Image,
            createCanvas(w, h) {
                const canvas = createRgbaCanvas(w, h);
                if (!output) {
                    output = canvas;
                    const ctx = canvas.getContext('2d');
                    const draw = ctx.drawImage;
                    ctx.drawImage = (src, ...args) => { layers.push(src); draw(src, ...args); };
                    canvas.getContext = () => ctx;
                }
                return canvas;
            },
        });
        assert.deepEqual(result.drawnLayers, ['base', 'outfit']);
        const alpha = (canvas, x, y) => canvas._data[(y * width + x) * 4 + 3];
        const [skin, coat] = layers;
        const source = await loadRealV2Image(`survival-sprite-v2/bases/${base}.png`);
        for (let y = 280; y < 380; y++) {
            for (let x = cx - 145; x <= cx + 145; x++) assert.equal(alpha(skin, x, y), alpha(source, x, y));
        }
        for (let y = 420; y < 680; y++) {
            // The fitted coat may hide a pixel but must not stretch or recolor the neck outline.
            for (let x = cx - 100; x <= cx + 100; x++) {
                const i = (y * width + x) * 4;
                if (skin._data[i + 3] < 128) continue;
                for (let c = 0; c < 4; c++) assert.equal(skin._data[i + c], source._data[i + c]);
            }
            assert.ok(alpha(output, cx, y) >= 128, `${base}/${outfit}: center y=${y}`);
            for (const dir of [-1, 1]) {
                let x = cx;
                while (x >= 0 && x < width && alpha(coat, x, y) < 128) x += dir;
                if (x < 0 || x >= width) continue;
                for (let i = cx; i !== x; i += dir) {
                    assert.ok(alpha(output, i, y) >= 128, `${base}/${outfit}: gap ${i},${y}`);
                }
                if (y < 550) continue;
                let edge = dir < 0 ? 0 : width - 1;
                while (edge !== x && alpha(coat, edge, y) < 128) {
                    assert.ok(alpha(skin, edge, y) < 128, `${base}/${outfit}: exposed shoulder`);
                    edge -= dir;
                }
            }
        }
        assert.equal(measureAlphaYBounds(output).maxY, height - 1);
        if (outfit === 'scout') assert.ok(alpha(output, cx, height - 1) >= 128);
    }
});

test('v2 side hair does not erase ears or bite into the jaw, even without an outfit', async () => {
    const kit = buildWastelandV2Kit();
    kit.style.shadowOpacity = 0;
    for (const [base, hair] of [['fem_mature_full', 'wolf_cut'], ['masc_broad', 'bob'], ['fem_young', 'hime_cut']]) {
        const source = await loadRealV2Image(`survival-sprite-v2/bases/${base}.png`);
        let output;
        const res = await composeSprite(kit, { picks: { base, hair } }, {
            loadImage: loadRealV2Image,
            createCanvas(w, h) {
                const canvas = createRgbaCanvas(w, h);
                output ??= canvas;
                return canvas;
            },
        });
        assert.equal(res.fallback, false);
        assert.ok(res.drawnLayers.includes('hair'));
        const { eyeY } = kit.layers.find(l => l.id === 'base').parts.find(p => p.id === base).meta.anchors;
        for (let y = eyeY - 15; y <= eyeY + 108; y++) {
            for (let x = 230; x < 540; x++) {
                const i = (kit.width * y + x) * 4;
                if (source._data[i + 3] !== 255) continue;
                for (let c = 0; c < 3; c++) assert.equal(output._data[i + c], source._data[i + c]);
            }
        }
    }
});

test('T5-P3: tall fem_scarred with high-top hairs (ponytail, hair_bun, messy, pixie_short) & tactical_helmet never crops top or floats bottom', async () => {
    const kit = buildWastelandV2Kit();
    const cases = [
        { label: 'ponytail', picks: { base: 'fem_scarred', outfit: 'tactical_vest', hair: 'ponytail', gear: 'goggles' } },
        { label: 'hair_bun', picks: { base: 'fem_scarred', outfit: 'tactical_vest', hair: 'hair_bun' } },
        { label: 'messy', picks: { base: 'fem_scarred', outfit: 'tactical_vest', hair: 'messy' } },
        { label: 'pixie_short', picks: { base: 'fem_scarred', outfit: 'tactical_vest', hair: 'pixie_short' } },
        { label: 'tactical_helmet', picks: { base: 'fem_scarred', outfit: 'tactical_vest', hair: 'ponytail', gear: 'tactical_helmet' } },
    ];

    for (const c of cases) {
        let lastCanvas = null;
        const createCanvas = (w, h) => {
            lastCanvas = createRgbaCanvas(w, h);
            return lastCanvas;
        };
        const res = await composeSprite(
            kit,
            { kitId: 'wasteland-v2', picks: c.picks, body: { height: 'tall', build: 'average', bust: 'medium' } },
            { loadImage: loadRealV2Image, createCanvas },
        );
        assert.equal(res.ok, true, `${c.label}: composeSprite ok`);
        assert.equal(res.fallback, false, `${c.label}: no fallback`);
        const bounds = measureAlphaYBounds(lastCanvas);
        assert.ok(bounds.minY >= 8, `${c.label}: top must not be cropped (minY=${bounds.minY}, expected >= 8)`);
        assert.equal(bounds.maxY, kit.height - 1, `${c.label}: bottom must stay flush at canvas bottom (maxY=${bounds.maxY}, expected ${kit.height - 1})`);
    }
});

test('T5-P1 & T5-P4: survival isolates legacy normal-IGS spriteDefaultScale, dialogSkin, and worldview while honoring explicit survival saves', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="chat"></div></body></html>', { url: 'https://igs.invalid/' });
    const storage = createMemoryStorage({
        igs_bridge_config: JSON.stringify({
            sceneAssets: {
                enabled: false,
                worldview: 'ancient',
                ancient: true,
                dialogSkin: 'wuxia-ink',
                cards: {
                    'card:test': { worldview: 'ancient', ancient: true, dialogSkin: 'wuxia-ink' },
                },
            },
        }),
        'igs-reader-settings-v9-default': JSON.stringify({
            spriteDefaultScale: 100,
            spriteGenderScale: { enabled: true, female: 90, male: 100, other: 95 },
            dialogSkin: 'wuxia-ink',
            fontSize: 18,
        }),
    });

    const app = bootstrapIGS({
        global: {
            document: dom.window.document,
            localStorage: storage,
            Event: dom.window.Event,
            CustomEvent: dom.window.CustomEvent,
            dispatchEvent: dom.window.dispatchEvent.bind(dom.window),
            addEventListener: dom.window.addEventListener.bind(dom.window),
            removeEventListener: dom.window.removeEventListener.bind(dom.window),
        },
        autoAttachMagicWand: false,
        autoAttachCampLauncher: false,
        autoAttachExplorationPill: false,
        autoPrefetchSurvivalBg: false,
        autoEnterSurvivalUi: false,
        startupDelayMs: 0,
    });

    // 1. Legacy normal-IGS values in localStorage are isolated to survival defaults
    assert.equal(SURVIVAL_DEFAULT_SPRITE_SCALE, 88);
    const snap0 = app.getUnifiedSettings({});
    assert.equal(snap0.readerSettings.spriteDefaultScale, SURVIVAL_DEFAULT_SPRITE_SCALE);
    assert.equal(snap0.readerSettings.spriteGenderScale.enabled, false);
    assert.equal(snap0.readerSettings.dialogSkin, 'wasteland-rust');
    assert.equal(snap0.bridge.sceneAssets.worldview, 'apocalypse');
    assert.equal(snap0.bridge.sceneAssets.ancient, false);
    assert.equal(snap0.bridge.sceneAssets.dialogSkin, '');
    assert.equal(snap0.bridge.sceneAssets.cards['card:test'].worldview, undefined);
    assert.equal(snap0.bridge.sceneAssets.cards['card:test'].dialogSkin, undefined);

    // 2. Saving an unrelated setting (fontSize) keeps survival defaults without inheriting legacy 100 / wuxia-ink
    app.saveUnifiedSettings({
        readerSettings: { ...snap0.readerSettings, fontSize: 21 },
    });
    const snap1 = app.getUnifiedSettings({});
    assert.equal(snap1.readerSettings.fontSize, 21);
    assert.equal(snap1.readerSettings.spriteDefaultScale, SURVIVAL_DEFAULT_SPRITE_SCALE);
    assert.equal(snap1.readerSettings.dialogSkin, 'wasteland-rust');

    // 3. Explicit user adjustment in survival mode is respected and persisted
    app.saveUnifiedSettings({
        readerSettings: { ...snap1.readerSettings, spriteDefaultScale: 92, dialogSkin: 'gradient-veil' },
    });
    const snap2 = app.getUnifiedSettings({});
    assert.equal(snap2.readerSettings.spriteDefaultScale, 92);
    assert.equal(snap2.readerSettings.dialogSkin, 'gradient-veil');

    await app.shutdown();
});

test('T5-P4: survival continue/title screen hides beautification style label while preserving normal IGS behavior', () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="ov"></div></body></html>');
    const overlay = dom.window.document.getElementById('ov');

    // Survival resume screen: even if skin is wuxia-ink or wasteland-rust, no style badge or seal appears
    const survModel = buildTitleScreenModel({
        snapshot: {
            readerSettings: { dialogSkin: 'wuxia-ink', _worldview: 'apocalypse' },
            content: {},
        },
        gate: createTitleGate({ resume: { label: '第 2 楼 · 第 4 页' } }),
        card: { name: '末日求生' },
        hideStyleBadge: true,
    });
    const layer = renderTitleScreen(overlay, survModel);
    assert.ok(layer.innerHTML.includes('继续'));
    assert.equal(layer.querySelector('.igs-ts-tag'), null);
    assert.equal(layer.querySelector('.igs-ts-title-seal'), null);
    assert.equal(layer.innerHTML.includes('水墨武侠'), false);
    assert.equal(layer.innerHTML.includes('废土锈铁'), false);

    // Normal IGS (hideStyleBadge omitted): keeps .igs-ts-tag with worldview & dialogSkinLabel intact
    const normalModel = buildTitleScreenModel({
        snapshot: {
            readerSettings: { dialogSkin: 'wuxia-ink', _worldview: 'ancient' },
            content: {},
        },
        gate: createTitleGate({ resume: { label: '第 2 楼 · 第 4 页' } }),
        card: { name: '江湖梦' },
    });
    const normalLayer = renderTitleScreen(overlay, normalModel);
    assert.ok(normalLayer.querySelector('.igs-ts-tag'));
    assert.ok(normalLayer.innerHTML.includes('水墨武侠'));
});

test('T5-P2: fake streaming cooperation waits for status === published before parsing/loading story', async () => {
    // 1. toCurrentReaderMessage ignores partial currentBody while status is busy/preparing
    const busySnap = {
        ok: true,
        sessionId: 's1',
        branchId: 'b1',
        revision: 2,
        headTurnId: 't1',
        status: 'busy',
        currentBody: '[igs-char:陈默|平静|半截流式未闭合',
        turns: [{ ordinal: 1, turnId: 't1', parentTurnId: null, input: 'hi', body: '已发布的完整第一回合。' }],
    };
    const busyView = toCurrentReaderMessage(busySnap);
    assert.equal(busyView.ok, true);
    assert.equal(busyView.message.body, '已发布的完整第一回合。');

    const pubSnap = { ...busySnap, status: 'published', currentBody: '完整发布后的正文。' };
    const pubView = toCurrentReaderMessage(pubSnap);
    assert.equal(pubView.message.body, '完整发布后的正文。');

    // 2. zero-layer-message-host onImageFloorReady ignores busy/preparing and fires only on published
    const listeners = new Set();
    let cached = { ok: true, headTurnId: 't1', status: 'published', turns: [{ ordinal: 1, turnId: 't1', body: 't1' }] };
    const fakeSource = {
        getCached: () => cached,
        subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    };
    const msgHost = createZeroLayerMessageHost({}, { logicalSource: fakeSource });
    const fired = [];
    const off = msgHost.onImageFloorReady((ord) => fired.push(ord));

    for (const fn of listeners) {
        fn({ ok: true, status: 'busy', headTurnId: 't2', turns: [{ ordinal: 1, turnId: 't1' }, { ordinal: 2, turnId: 't2' }] });
        fn({ ok: true, status: 'preparing', headTurnId: 't2', turns: [{ ordinal: 1, turnId: 't1' }, { ordinal: 2, turnId: 't2' }] });
    }
    assert.deepEqual(fired, [], 'busy/preparing snapshots must not fire onImageFloorReady');

    for (const fn of listeners) {
        fn({ ok: true, status: 'published', headTurnId: 't2', turns: [{ ordinal: 1, turnId: 't1' }, { ordinal: 2, turnId: 't2' }] });
    }
    assert.deepEqual(fired, [2], 'published snapshot fires onImageFloorReady once');
    off();

    // 3. turn-composer waitForBatchPublish waits until status === published even if headTurnId advances during busy
    const tcListeners = new Set();
    let tcSnap = {
        ok: true,
        sessionId: 's1',
        branchId: 'b1',
        revision: 1,
        headTurnId: 't1',
        status: 'published',
        turns: [{ ordinal: 1, turnId: 't1', parentTurnId: null, input: 'init', body: 't1' }],
    };
    const composer = createTurnComposer({
        logicalSource: {
            read: async () => tcSnap,
            subscribe: (fn) => { tcListeners.add(fn); return () => tcListeners.delete(fn); },
        },
        submitZeroLayerInput: async () => {
            // Simulate streaming phase: status is busy while provisional headTurnId appears
            tcSnap = {
                ok: true,
                sessionId: 's1',
                branchId: 'b1',
                revision: 2,
                headTurnId: 't2',
                status: 'busy',
                turns: [
                    { ordinal: 1, turnId: 't1', parentTurnId: null, input: 'init', body: 't1' },
                    { ordinal: 2, turnId: 't2', parentTurnId: 't1', input: '继续探索', body: '[igs-char:半截' },
                ],
            };
            return { ok: true };
        },
        pollIntervalMs: 15,
    });

    let settled = false;
    const submitPromise = composer.submitTurn({ playerText: '继续探索', timeoutMs: 2000 }).then((r) => {
        settled = true;
        return r;
    });
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(settled, false, 'submitTurn must stay pending while zero-layer status is busy');

    // Now finish fake-stream and transition to published
    tcSnap = {
        ...tcSnap,
        revision: 3,
        status: 'published',
        turns: [
            { ordinal: 1, turnId: 't1', parentTurnId: null, input: 'init', body: 't1' },
            { ordinal: 2, turnId: 't2', parentTurnId: 't1', input: '继续探索', body: '完整发布后的探索剧情。' },
        ],
    };
    for (const fn of tcListeners) fn({ kind: 'changed', ...tcSnap });
    const res = await submitPromise;
    assert.equal(res.ok, true);
    assert.equal(res.headTurnId, 't2');
});
