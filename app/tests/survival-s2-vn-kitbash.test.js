import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { IGS_HUD_STYLE_ID, createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';
import {
    KITBASH_LIBRARY_STORAGE_KEY,
    KITBASH_PROP_CATALOG,
    KITBASH_PROP_IDS,
    KITBASH_SHELL_CONFIGS,
    KITBASH_TINT_PROFILES,
    VALID_VISUAL_SHELLS,
    applyCharcoalSobelFilter,
    clearKitbashRenderCache,
    computeKitbashVisualHash,
    getKitbashShellFallbackUrl,
    loadPersonalBlueprintLibrary,
    normalizeKitbashPropId,
    removeFromPersonalBlueprintLibrary,
    renderBlueprintArchiveCardHtml,
    renderKitbashDeskSketchDataUrl,
    renderKitbashOilDataUrl,
    resolveKitbashVisualSpec,
    saveToPersonalBlueprintLibrary,
} from '../src/visual/survival/camp-kitbash-renderer.js';

function createFakeReaderHostHarness(dom) {
    const bridgeConfig = {
        openMode: 'fullscreen',
        sourceFilter: { enabled: false },
        readerSettings: {
            toolbarSplit: 'split',
            dialogBarBtns: ['prev', 'next', 'next-turn'],
            typewriter: { enabled: false },
            tts: { enabled: false },
            voiceBark: { enabled: false },
            audioMaster: { enabled: false },
            bgm: { enabled: false },
            ambientSound: { enabled: false },
            weatherFx: { enabled: false },
            stageShake: { enabled: false },
            combatExpansion: { enabled: false },
            statusHud: { enabled: false },
            sentencePaging: true,
        },
    };
    const host = createIgsReaderHost({
        global: dom.window,
        getBridgeConfig: () => bridgeConfig,
        getSettings: () => bridgeConfig.readerSettings,
        saveBridgeConfig: () => ({ ok: true }),
    });
    return host;
}

test('P0-1 & P0-2: fullscreen VN intercepts ArrowRight/Left/Space/PageDown/PageUp without leaking to SillyTavern, respects editable focus, cleans up on close, and #igs-btn-skip-end jumps to last page', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><textarea id="send_textarea"></textarea><div id="editable_box" contenteditable="true">edit</div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const win = dom.window;
    const doc = win.document;

    // 模拟 SillyTavern 全局 swipe 监听器（分别挂在 document capture/bubble 与 window bubble）
    const stLeakedKeys = [];
    const stDocCapture = (e) => stLeakedKeys.push(`doc-cap:${e.key}`);
    const stDocBubble = (e) => stLeakedKeys.push(`doc-bub:${e.key}`);
    const stWinBubble = (e) => stLeakedKeys.push(`win-bub:${e.key}`);
    doc.addEventListener('keydown', stDocCapture, true);
    doc.addEventListener('keydown', stDocBubble, false);
    win.addEventListener('keydown', stWinBubble, false);

    const host = createFakeReaderHostHarness(dom);
    try {
        const opened = await host.openReader({
            mode: 'fullscreen',
            messageId: 10,
            message: {
                mes: '第一段旁白落地。\n第二段风声掠过废墟。\n第三段终局停驻于此。',
            },
        });
        assert.equal(opened.ok, true, 'openReader should succeed');
        assert.equal(host.getState().activeReader.index, 0);

        // P0-2: #igs-btn-skip-end 紧挨 #igs-btn-next 与 #igs-btn-next-turn 旁，且非末页 .igs-controls 隐藏
        const overlay = doc.getElementById('igs-overlay');
        assert.ok(overlay, '#igs-overlay must be mounted');
        const dialogBar = overlay.querySelector('#igs-dialog-bar');
        const skipEndBtn = overlay.querySelector('#igs-btn-skip-end');
        const nextBtn = dialogBar.querySelector('#igs-btn-next');
        const nextTurnBtn = dialogBar.querySelector('#igs-btn-next-turn');
        const controls = overlay.querySelector('.igs-controls');
        assert.ok(skipEndBtn, '#igs-btn-skip-end must exist in #igs-dialog-bar');
        assert.equal(skipEndBtn.parentNode, dialogBar);
        assert.equal(skipEndBtn.getAttribute('title'), '跳至本轮末句（显出输入框）');
        assert.ok(nextBtn && nextTurnBtn, 'next and next-turn buttons should exist in dialog bar');
        assert.equal(skipEndBtn.nextSibling, nextTurnBtn, '#igs-btn-skip-end should sit immediately before #igs-btn-next-turn');
        assert.equal(controls.style.display, 'none', 'non-last page keeps .igs-controls hidden');

        // P0-1: ArrowRight -> next 且完全阻断冒泡到 SillyTavern
        const evRight = new win.KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evRight);
        assert.equal(evRight.defaultPrevented, true);
        assert.equal(host.getState().activeReader.index, 1, 'ArrowRight must advance segment');
        assert.deepEqual(stLeakedKeys, [], 'ArrowRight must not leak to SillyTavern listeners');

        // Space -> next 且完全阻断
        const evSpace = new win.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evSpace);
        assert.equal(evSpace.defaultPrevented, true);
        assert.equal(host.getState().activeReader.index, 2, 'Space must advance segment');
        assert.deepEqual(stLeakedKeys, [], 'Space must not leak to SillyTavern listeners');

        // ArrowLeft -> prev 且完全阻断
        const evLeft = new win.KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evLeft);
        assert.equal(evLeft.defaultPrevented, true);
        assert.equal(host.getState().activeReader.index, 1, 'ArrowLeft must move to previous segment');
        assert.deepEqual(stLeakedKeys, [], 'ArrowLeft must not leak to SillyTavern listeners');

        // PageUp / PageDown 也必须被拦截不穿透
        const evPgUp = new win.KeyboardEvent('keydown', { key: 'PageUp', code: 'PageUp', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evPgUp);
        assert.equal(evPgUp.defaultPrevented, true);
        assert.equal(host.getState().activeReader.index, 0);
        assert.deepEqual(stLeakedKeys, [], 'PageUp must not leak to SillyTavern listeners');

        const evPgDn = new win.KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evPgDn);
        assert.equal(evPgDn.defaultPrevented, true);
        assert.equal(host.getState().activeReader.index, 1);
        assert.deepEqual(stLeakedKeys, [], 'PageDown must not leak to SillyTavern listeners');

        // 焦点位于 <textarea> 或 [contenteditable="true"] 时不得拦截
        const textarea = doc.getElementById('send_textarea');
        textarea.focus();
        const evInTextarea = new win.KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        textarea.dispatchEvent(evInTextarea);
        assert.equal(host.getState().activeReader.index, 1, 'ArrowRight inside textarea must not flip VN page');
        assert.ok(stLeakedKeys.length > 0, 'ArrowRight inside textarea should propagate normally');

        stLeakedKeys.length = 0;
        const editable = doc.getElementById('editable_box');
        const evInEditable = new win.KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        editable.dispatchEvent(evInEditable);
        assert.equal(host.getState().activeReader.index, 1, 'ArrowRight inside contenteditable must not flip VN page');
        assert.ok(stLeakedKeys.length > 0, 'ArrowRight inside contenteditable should propagate normally');

        // 焦点回到非输入区后，点击 #igs-btn-skip-end 立即跳到末句并显出 .igs-controls
        doc.body.focus();
        skipEndBtn.click();
        assert.equal(host.getState().activeReader.index, 2, 'clicking #igs-btn-skip-end must jump to last segment');
        assert.equal(controls.style.display, '', 'clicking #igs-btn-skip-end must reveal .igs-controls on last page');

        // 关闭阅读器后必须干净移除 window capture 监听器
        stLeakedKeys.length = 0;
        host.closeReader();
        assert.equal(host.getState().activeReader, null);
        const evAfterClose = new win.KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        doc.body.dispatchEvent(evAfterClose);
        assert.equal(evAfterClose.defaultPrevented, false, 'after closeReader, ArrowRight must no longer be intercepted');
        assert.ok(stLeakedKeys.includes('doc-bub:ArrowRight') && stLeakedKeys.includes('win-bub:ArrowRight'));
    } finally {
        doc.removeEventListener('keydown', stDocCapture, true);
        doc.removeEventListener('keydown', stDocBubble, false);
        win.removeEventListener('keydown', stWinBubble, false);
        host.closeReader();
        dom.window.close();
    }
});

test('P0-6: survival-igs-hud injects dark frosted slate backdrop and high-contrast text-shadow for #igs-status-hud', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const hud = createSurvivalIgsHud({ global: dom.window });
    try {
        hud.setReaderLastPage(false);
        const styleEl = dom.window.document.getElementById(IGS_HUD_STYLE_ID);
        assert.ok(styleEl, 'HUD style tag must be mounted');
        const css = styleEl.textContent || '';
        assert.ok(css.includes('#igs-status-hud:not([hidden]):not(.igs-hud-collapsed)'), 'must target visible #igs-status-hud');
        assert.ok(css.includes('rgba(14, 18, 24, 0.72)'), 'must apply translucent dark slate background');
        assert.ok(css.includes('backdrop-filter:blur(8px)'), 'must apply frosted blur');
        assert.ok(css.includes('border:1px solid rgba(255, 255, 255, 0.12)'), 'must apply subtle border');
        assert.ok(css.includes('text-shadow:0 1px 2px rgba(0, 0, 0, 0.75)'), 'must apply legible text-shadow');
    } finally {
        hud.destroy();
        dom.window.close();
    }
});

test('Phase 2B camp-kitbash-renderer: 15 shells, 5 tints, 28 props, 0ms fallbacks, and headless graceful degradation', async () => {
    clearKitbashRenderCache();
    assert.equal(VALID_VISUAL_SHELLS.length, 15);
    assert.equal(Object.keys(KITBASH_TINT_PROFILES).length, 5);
    assert.equal(KITBASH_PROP_IDS.length, 28);

    for (const shell of VALID_VISUAL_SHELLS) {
        const cfg = KITBASH_SHELL_CONFIGS[shell];
        assert.ok(cfg, `shell config must exist for ${shell}`);
        for (const slot of ['roof', 'facade', 'door', 'yard']) {
            const anchor = cfg.anchors[slot];
            assert.ok(anchor && anchor.x > 0 && anchor.x < 1 && anchor.y > 0 && anchor.y < 1, `${shell}.${slot} anchor invalid`);
        }
        const oilUrl = getKitbashShellFallbackUrl({ visualSpec: { shell } }, { viewMode: 'oil' });
        const deskUrl = getKitbashShellFallbackUrl({ visualSpec: { shell } }, { viewMode: 'desk' });
        assert.ok(oilUrl.endsWith('.webp'), `oil fallback for ${shell} must be .webp: ${oilUrl}`);
        assert.ok(deskUrl.endsWith('.webp'), `desk fallback for ${shell} must be .webp: ${deskUrl}`);
    }

    // 别名归并验证
    assert.equal(normalizeKitbashPropId('neon_sign'), 'neon_tubes');
    assert.equal(normalizeKitbashPropId('loudspeaker'), 'roof_megaphone');
    assert.equal(normalizeKitbashPropId('sandbags'), 'sandbag_emplacement');
    assert.equal(normalizeKitbashPropId('unknown_junk'), '');

    const sampleBp = {
        id: 'bp_neon_pub',
        name: '废土霓虹酒馆',
        proposedBy: '老周',
        createdDay: 7,
        visualSpec: {
            shell: 'brick_house',
            tint: 'amber_magenta',
            props: ['neon_tubes', 'tavern_barrel_sign', 'warm_window_glow', 'fairy_string_lights', 'pa_speakers'],
        },
    };
    const spec = resolveKitbashVisualSpec(sampleBp);
    assert.equal(spec.shell, 'brick_house');
    assert.equal(spec.tint, 'amber_magenta');
    assert.equal(spec.props.length, 5);

    const hashA = computeKitbashVisualHash(sampleBp);
    const hashB = computeKitbashVisualHash({ ...sampleBp, visualSpec: { ...sampleBp.visualSpec, tint: 'cold_steel' } });
    assert.notEqual(hashA, hashB, 'visual hash must change when tint changes');

    // Node 无 Canvas 环境下应优雅降级为同步底座 URL，绝不抛错
    const degradedOil = await renderKitbashOilDataUrl(sampleBp);
    const degradedDesk = await renderKitbashDeskSketchDataUrl(sampleBp);
    assert.equal(degradedOil, getKitbashShellFallbackUrl(sampleBp, { viewMode: 'oil' }));
    assert.equal(degradedDesk, getKitbashShellFallbackUrl(sampleBp, { viewMode: 'desk' }));
});

test('Phase 2B camp-kitbash-renderer: Sobel charcoal filter extracts edges & makes white/transparent background transparent', () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // 左半透明，中间亮白，右半深黑（形成锐利垂直边界）
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const p = (y * w + x) * 4;
            if (x < 4) {
                rgba[p] = 0; rgba[p + 1] = 0; rgba[p + 2] = 0; rgba[p + 3] = 0;
            } else if (x < 10) {
                rgba[p] = 250; rgba[p + 1] = 250; rgba[p + 2] = 250; rgba[p + 3] = 255;
            } else {
                rgba[p] = 20; rgba[p + 1] = 20; rgba[p + 2] = 20; rgba[p + 3] = 255;
            }
        }
    }

    const filtered = applyCharcoalSobelFilter(rgba, w, h);
    // 1. 透明区域保持完全透明
    assert.equal(filtered[(8 * w + 1) * 4 + 3], 0, 'transparent pixels must remain alpha=0');
    // 2. 纯白平坦区域透明化（无灰白底块）
    assert.equal(filtered[(8 * w + 6) * 4 + 3], 0, 'flat white region must become transparent');
    // 3. 锐利边缘处提取出深炭笔墨线
    const edgeIdx = (8 * w + 10) * 4;
    assert.ok(filtered[edgeIdx + 3] > 120, `expected strong charcoal stroke at edge, got alpha=${filtered[edgeIdx + 3]}`);
    assert.ok(filtered[edgeIdx] < 60 && filtered[edgeIdx + 1] < 60 && filtered[edgeIdx + 2] < 60, 'charcoal ink must be dark');
});

test('Phase 2B camp-kitbash-renderer: mocked Canvas pipeline renders all 28 props and caches oil + desk data URLs', async () => {
    clearKitbashRenderCache();
    let drawCalls = 0;
    const fakeCtx = {
        globalCompositeOperation: 'source-over',
        globalAlpha: 1,
        fillStyle: '',
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        ellipse() { drawCalls += 1; },
        arc() { drawCalls += 1; },
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() {},
        fillRect() {},
        clearRect() {},
        drawImage() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        getImageData(_x, _y, w, h) {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < data.length; i += 4) {
                data[i] = (i / 4) % 2 === 0 ? 30 : 230;
                data[i + 1] = data[i];
                data[i + 2] = data[i];
                data[i + 3] = 255;
            }
            return { data, width: w, height: h };
        },
        putImageData() {},
    };
    const fakeDoc = {
        createElement(tag) {
            assert.equal(tag, 'canvas');
            return {
                width: 0,
                height: 0,
                getContext() { return fakeCtx; },
                toDataURL() { return 'data:image/png;base64,MOCKKITBASH'; },
            };
        },
    };
    class FakeImage {
        constructor() {
            this.naturalWidth = 256;
            this.naturalHeight = 256;
        }
        set src(_v) {
            queueMicrotask(() => { if (typeof this.onload === 'function') this.onload(); });
        }
    }

    const bpAllProps = {
        id: 'bp_all_28',
        name: '全挂件测试堡垒',
        visualSpec: {
            shell: 'fort_bastion',
            tint: 'hazard_rust',
            props: [...KITBASH_PROP_IDS],
        },
    };
    const oilUrl1 = await renderKitbashOilDataUrl(bpAllProps, { document: fakeDoc, Image: FakeImage, size: 128 });
    assert.equal(oilUrl1, 'data:image/png;base64,MOCKKITBASH');
    assert.ok(drawCalls > 50, `expected impasto brushwork calls across 28 props, got ${drawCalls}`);

    const callsAfterFirst = drawCalls;
    const oilUrl2 = await renderKitbashOilDataUrl(bpAllProps, { document: fakeDoc, Image: FakeImage, size: 128 });
    assert.equal(oilUrl2, oilUrl1);
    assert.equal(drawCalls, callsAfterFirst, 'second oil render must hit cache');

    const deskUrl1 = await renderKitbashDeskSketchDataUrl(bpAllProps, { document: fakeDoc, Image: FakeImage, size: 128 });
    assert.equal(deskUrl1, 'data:image/png;base64,MOCKKITBASH');
    const deskUrl2 = await renderKitbashDeskSketchDataUrl(bpAllProps, { document: fakeDoc, Image: FakeImage, size: 128 });
    assert.equal(deskUrl2, deskUrl1);
});

test('Phase 2B camp-kitbash-renderer: archive card HTML and personal blueprint library CRUD', () => {
    const bp = {
        id: 'bp_radio_tavern',
        name: '铁锈电台<script>alert(1)</script>',
        proposedBy: '沈青禾',
        createdDay: 12,
        description: '利用废弃中继塔改建的夜间广播与议事酒馆。',
        visualSpec: {
            shell: 'radio_mast',
            tint: 'amber_magenta',
            props: ['antenna_array', 'warm_window_glow', 'roof_megaphone'],
        },
        benefits: ['每日营地士气 +6', '探险通讯预警 +15%'],
        sideEffects: ['每日额外消耗电力 1', '夜间广播略微提升威胁度'],
    };
    const htmlWithActions = renderBlueprintArchiveCardHtml(bp, {
        showApprovalActions: true,
        balanceReport: {
            cost: { wood: 10, scrap: 14, power: 2 },
            workHours: 18,
            score: 'B+',
        },
    });
    assert.ok(htmlWithActions.includes('data-blueprint-card="1"'));
    assert.ok(htmlWithActions.includes('data-blueprint-id="bp_radio_tavern"'));
    assert.ok(htmlWithActions.includes('沈青禾'));
    assert.ok(htmlWithActions.includes('第 12 天'));
    assert.ok(htmlWithActions.includes('木材 ×10 · 废铁 ×14 · 电力 ×2'));
    assert.ok(htmlWithActions.includes('18 工时'));
    assert.ok(htmlWithActions.includes('每日营地士气 +6'));
    assert.ok(htmlWithActions.includes('每日额外消耗电力 1'));
    assert.ok(htmlWithActions.includes('data-bp-action="approve"'));
    assert.ok(htmlWithActions.includes('data-bp-action="redraft"'));
    assert.ok(htmlWithActions.includes('data-bp-action="cancel"'));
    assert.equal(htmlWithActions.includes('<script>'), false, 'HTML must escape untrusted blueprint text');

    const htmlReadOnly = renderBlueprintArchiveCardHtml(bp, { showApprovalActions: false });
    assert.equal(htmlReadOnly.includes('data-bp-action="approve"'), false, 'approval actions must hide when showApprovalActions is false');

    // 个人废土图鉴库 CRUD + 损坏 JSON 容错
    const map = new Map();
    const fakeStorage = {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
    };
    assert.deepEqual(loadPersonalBlueprintLibrary(fakeStorage), []);

    const saved1 = saveToPersonalBlueprintLibrary(bp, fakeStorage);
    assert.equal(saved1.ok, true);
    assert.equal(saved1.items.length, 1);
    assert.ok(map.has(KITBASH_LIBRARY_STORAGE_KEY));

    // 同 ID 更新不产生重复项
    const saved2 = saveToPersonalBlueprintLibrary({ ...bp, name: '铁锈电台 v2' }, fakeStorage);
    assert.equal(saved2.ok, true);
    assert.equal(saved2.items.length, 1);
    assert.equal(saved2.items[0].name, '铁锈电台 v2');

    // 追加第二个并删除第一个
    saveToPersonalBlueprintLibrary({ id: 'bp_herb_house', name: '草药温室' }, fakeStorage);
    assert.equal(loadPersonalBlueprintLibrary(fakeStorage).length, 2);

    const removed = removeFromPersonalBlueprintLibrary('bp_radio_tavern', fakeStorage);
    assert.equal(removed.ok, true);
    assert.equal(removed.removed, true);
    assert.deepEqual(loadPersonalBlueprintLibrary(fakeStorage).map((x) => x.id), ['bp_herb_house']);

    // 损坏 JSON 时安全回退空数组，不抛错
    fakeStorage.setItem(KITBASH_LIBRARY_STORAGE_KEY, '{broken json');
    assert.deepEqual(loadPersonalBlueprintLibrary(fakeStorage), []);
});
