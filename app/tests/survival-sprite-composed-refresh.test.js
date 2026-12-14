import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

import { runSurvivalBuild } from '../scripts/build-survival.js';
import { createEventBus } from '../src/core/event-bus.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { GENERATED_ASSET_UPDATED_EVENT } from '../src/stubs/generated-images.js';

let buildOutDir = '';
let survivalDebugBundleUrl = '';

before(async () => {
    buildOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igs-survival-sprite-refresh-'));
    await runSurvivalBuild({ outDir: buildOutDir });
    survivalDebugBundleUrl = pathToFileURL(path.join(buildOutDir, 'igs-survival.bundle.debug.js')).href;
});

after(() => {
    if (buildOutDir) {
        fs.rmSync(buildOutDir, { recursive: true, force: true });
    }
});

function createFakeZeroLayerApi(turns) {
    const listeners = new Set();
    const head = turns[turns.length - 1] || null;
    const snapshot = {
        protocolVersion: 1,
        sessionId: 'sess-sprite-refresh',
        branchId: 'main',
        carrierRef: { carrierId: 'c0', swipeId: 0 },
        headTurnId: head ? head.turnId : null,
        revision: 1,
        status: 'published',
        currentBody: head ? head.body : '',
        currentPublicState: { availability: 'unavailable', value: null },
        snapshotToken: 'tok-main-1',
    };
    return {
        zeroLayer: {
            async getSnapshot({ version }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                return { ok: true, value: snapshot };
            },
            async readHistory({ version, limit = 100 }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                return { ok: true, value: { items: turns.slice(-limit).map((item) => ({ ...item })), hasMore: false, nextCursor: null } };
            },
            subscribe(listener) {
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot });
                return () => listeners.delete(listener);
            },
        },
    };
}

test('立绘首次同步命中剪影后，拼装完成派发 sprite-composed 使楼层缓存失效并刷新 snapshot.spriteImage 与 #igs-sprite', async (t) => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const win = dom.window;
    // jsdom 默认不加载图片且无 Image.prototype.decode，提供即刻完成的解码桩以贴近浏览器真实绘帧行为。
    win.Image = class FakeImage {
        decode() { return Promise.resolve(); }
    };
    const silhouetteUrl = 'data:image/webp;base64,c2lsaG91ZXR0ZS1wZW5kaW5n';
    const composedUrl = 'data:image/webp;base64,Y29tcG9zZWQtcmluLXNwcml0ZQ==';

    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: '观察四周',
            body: '[igs-scene:废土营地|清晨|阴]\n[igs-char:凛|警惕|东北方有动静。]',
        },
    ]);
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-sprite-composed-refresh', chat: [], name1: '林野' }) };

    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    const prevResolver = globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    globalThis.IGS_AUTO_BOOTSTRAP = false;

    const bundle = await import(survivalDebugBundleUrl);
    const cachePending = Promise.withResolvers();
    const events = createEventBus();
    const updatedEvents = [];
    const offUpdated = events.on(GENERATED_ASSET_UPDATED_EVENT, (detail) => {
        updatedEvents.push(detail);
    });
    const igs = bundle.bootstrapIGS({
        global: win,
        events,
        indexedDB: null,
        autoEnterSurvivalUi: false,
        autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(),
        spriteCache: { get: () => cachePending.promise },
    });
    // 浏览器中 globalThis 与阅读器窗口同一对象；jsdom 下同步挂载解析钩子以复现真实阅读器链路。
    globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = win.__IGS_SURVIVAL_SPRITE_RESOLVE__;

    t.after(async () => {
        offUpdated();
        if (prevResolver === undefined) delete globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
        else globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = prevResolver;
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });

    const kit = igs.spriteProvider.getKit(igs.spriteProvider.getDefaultKitId());
    assert.ok(kit, 'default sprite kit should exist');
    kit.silhouetteUrl = silhouetteUrl;

    await igs.logicalSource.read();
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true, JSON.stringify(opened));
    await new Promise((resolve) => setImmediate(resolve));

    // 1. 首次同步解析：拼装尚未完成，floor.assets 命中并缓存剪影 URL，舞台立绘显示剪影。
    const beforeSnapshot = igs.getState().igsUi.activeReader.snapshot.content;
    assert.equal(beforeSnapshot.spriteCharacter, '凛');
    assert.equal(beforeSnapshot.spriteImage, silhouetteUrl);
    const spriteEl = win.document.getElementById('igs-sprite');
    assert.ok(spriteEl, '#igs-sprite element should mount');
    assert.ok(
        spriteEl.style.backgroundImage.includes(silhouetteUrl),
        `expected initial #igs-sprite backgroundImage to include silhouette URL, got: ${spriteEl.style.backgroundImage}`,
    );

    // 2. 拼装完成：触发 onComposed -> 派发 GENERATED_ASSET_UPDATED_EVENT { reason: 'sprite-composed', character: '凛' }。
    cachePending.resolve({ url: composedUrl, source: 'composed-cache' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(
        updatedEvents.some((ev) => ev?.reason === 'sprite-composed' && ev?.character === '凛'),
        `expected sprite-composed event for 凛, got: ${JSON.stringify(updatedEvents)}`,
    );

    // 3. 等待 reader-host 节流重绘窗口（IMAGE_REFRESH_BATCH_MS = 120ms）与图片解码微任务完成，验证 invalidate 使楼层缓存失效并刷新成图。
    await new Promise((resolve) => setTimeout(resolve, 250));
    await new Promise((resolve) => setImmediate(resolve));

    const afterSnapshot = igs.getState().igsUi.activeReader.snapshot.content;
    assert.equal(
        afterSnapshot.spriteImage,
        composedUrl,
        `expected refreshed snapshot.content.spriteImage to switch to composed URL, got: ${afterSnapshot.spriteImage}`,
    );
    const refreshedSpriteEl = win.document.getElementById('igs-sprite');
    assert.ok(refreshedSpriteEl, '#igs-sprite should remain mounted after refresh');
    assert.ok(
        refreshedSpriteEl.style.backgroundImage.includes(composedUrl),
        `expected refreshed #igs-sprite backgroundImage to include composed URL, got: ${refreshedSpriteEl.style.backgroundImage}`,
    );
    assert.equal(
        refreshedSpriteEl.style.backgroundImage.includes(silhouetteUrl),
        false,
        `expected refreshed #igs-sprite backgroundImage to replace silhouette URL, got: ${refreshedSpriteEl.style.backgroundImage}`,
    );
});
