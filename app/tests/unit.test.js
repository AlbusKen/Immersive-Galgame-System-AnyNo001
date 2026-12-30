import { createReaderImageService } from './helpers/media-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createInputChannel } from '../src/host/input-channel.js';
import { createPresetRegistry } from '../src/presets/preset-registry.js';
import { findOptionTable, extractOptionTexts, readOptionItems, OPTION_TABLE_NAMES } from '../src/choices/option-table.js';
import { parseDiceCommand, successLevel, rollD100, resolveDiceCommand, formatCheckMessage, findAcuDice } from '../src/choices/dice-check.js';
import {
    buildIgsTextPayload,
    cleanNarrativeSource,
    DEFAULT_SOURCE_FILTER,
    DEFAULT_VIRTUAL_REGEX,
    normalizeVirtualRegex,
} from '../src/scene/message-source.js';
import {
    buildNarrativeSegments,
    buildSegmentImageMap,
    parseImageSlots,
} from '../src/scene/image-slots.js';
import { parseSceneText } from '../src/scene/text-parser.js';
import { applyAlignStyle, pinEmbeddedHostFrame, syncEmbeddedHostFrame, watchEmbeddedFrameResize } from '../src/visual/igs-ui/reader-dom-render.js';
import {
    SPRITE_DISPLAY_SCALE_MIN,
    applySpriteDisplayScale,
    normalizeSettingsValue,
    normalizeSpriteDefaultScale,
    normalizeSpriteDisplayScale,
    resolveSpriteLayout,
    resolveActiveTheme,
    renderDialogueHtml,
    spriteStoredScale,
} from '../src/visual/igs-ui/settings-normalize.js';
import { normalizeReaderSettings } from '../src/visual/igs-ui/settings-host-normalize.js';
import { createSettingsRenderer as createSurvivalSettingsRenderer } from '../src/survival/settings-host-render-survival.js';
import {
    DIALOG_SKIN_BLACK_WHITE_MANGA,
    DIALOG_SKIN_CUTE_PINK,
    DIALOG_SKIN_GRADIENT_VEIL,
    DIALOG_SKIN_PLANT_COFFEE,
    normalizeDialogSkin,
} from '../src/visual/igs-ui/classic-dialog-skin.js';
import { normalizeGradientVeil } from '../src/visual/igs-ui/gradient-veil-dialog-skin.js';
import { runTextPipeline } from '../src/scene/text-pipeline.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { resolveScene } from '../src/scene/scene-resolver.js';
import { getResponsiveLayout } from '../src/visual/responsive-layout.js';
import { createReaderState } from '../src/visual/reader-state.js';
import { createStageModel } from '../src/visual/stage-model.js';
import { resolveVisualMode, VISUAL_MODES } from '../src/visual/visual-mode.js';
import { createPromptAdapter } from '../src/prompts/adapters/prompt-adapter.js';
import { naiRequestBuilder } from '../src/generated-images/request-builders/nai-builder.js';
import { fetchModels as fetchImageModels, generateImage as generateImageFromApi } from '../src/generated-images/image-api-client.js';

import { createPublicApi, attachPublicApi } from '../src/api/public-api.js';
import { createIgsCompatApi } from '../src/api/igs-compat.js';
import {
    createTavernHelperAdapter,
    ensureMessageImagePlaceholders,
} from '../src/host/tavern-helper-adapter.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { syncSpriteTextWait } from '../src/visual/igs-ui/reader-dom-render.js';
import { createPromptInjector } from '../src/host/prompt-injector.js';
import {
    extractSceneDirectives,
    lookupSceneAssetUrls,
    resolveSceneStateAtIndex,
} from '../src/scene/scene-directives.js';
import {
    DEFAULT_MOOD_GROUPS,
    buildMoodGroupsText,
    normalizeMoodGroups,
    resolveMoodGroup,
    fuzzyResolveMoodGroup,
} from '../src/scene/mood-groups.js';
import { loadMoodReview, recordMoodReview, MOOD_REVIEW_LIMIT } from '../src/scene/mood-review-store.js';
import { applyMoodAssignments, parseMoodClassification } from '../src/scene/mood-classify.js';
import { renderMoodReviewList } from '../src/visual/igs-ui/settings-fields.js';
import { handleSettingsAction } from '../src/visual/igs-ui/settings-actions.js';
import { getNextSettingsTheme, normalizeSettingsTheme } from '../src/visual/igs-ui/settings-theme.js';
import { renderCharacterAssetList, renderSceneAssetList, tableMultiSelect } from '../src/visual/igs-ui/settings-fields.js';
import { DEFAULT_SCENE_PROMPT_RULE, normalizeScenePromptRule } from '../src/visual/igs-ui/reader-host-constants.js';
import { PUBLIC_READER_MODES, getReaderModeLabel, isEmbeddedReaderMode, normalizePublicReaderMode } from '../src/schemas/reader-mode.js';
import { collapseBlankShells, ensureEmbeddedHost, findStorySpan, hideEmbeddedSourceText, isEmbeddedEditTrigger, isStoryHidden, resolveHostEditFinish, restoreBlankShells, restoreEmbeddedSourceText, resolveEmbeddedHostParent, storyEdgeLines, storyLines } from '../src/visual/igs-ui/embedded-reader-runtime.js';
import { buildReaderSourceSignature, createReaderSourceCache } from '../src/visual/igs-ui/reader-source-cache.js';
import { createChatStreamObserver } from '../src/host/chat-stream-observer.js';
import { INVENTORY_GROUP_ORDER, RECORD_ICONS, inventoryGroupLabel, inventoryIconKey } from '../src/visual/igs-ui/record-icons.js';
import { autoPlaceMapPoints, centerMapCamera } from '../src/visual/igs-ui/map-viewport.js';
import { parseLooseDate } from '../src/data/shujuku/record-model.js';
import { createCharacterMetricsLookup } from '../src/data/shujuku/character-metrics.js';

test('gate:igs-ui:embedded-edit-finish-matches-floor-done-or-cancel', () => {
    const mes = (attrs) => ({ getAttribute: (k) => (k in attrs ? attrs[k] : null) });
    const button = (cls, message) => {
        const node = { closest: (sel) => (sel === cls ? node : sel === '.mes' ? message : null) };
        return node;
    };
    const m5 = mes({ mesid: '5' });
    const m6 = mes({ mesid: '6' });
    assert.equal(resolveHostEditFinish(button('.mes_edit_done', m5), 5), 'done', '挂载楼层点完成');
    assert.equal(resolveHostEditFinish(button('.mes_edit_cancel', m5), '5'), 'cancel', '挂载楼层点取消');
    assert.equal(resolveHostEditFinish(button('.mes_edit_done', m6), 5), null, '其他楼层的完成不重开');
    assert.equal(resolveHostEditFinish(button('.mes_edit_done', mes({ 'data-mesid': '5' })), 5), 'done', 'data-mesid 兜底');
    assert.equal(resolveHostEditFinish({ closest: () => null }, 5), null, '非完成 / 取消点击');
    assert.equal(resolveHostEditFinish(button('.mes_edit_done', m5), null), null);
    assert.equal(resolveHostEditFinish(null, 5), null);
});

const appRoot = path.resolve(import.meta.dirname, '..');

test('gate:presets:registry-current-survives-storage-reload', () => {
    const bundle = readJson('fixtures/presets/text-presets-import-bundle.json');
    const storage = createMemoryStorage();
    const registry = createPresetRegistry({ storage });

    registry.importBundle(bundle);
    registry.setCurrent('text-filter-preset', 'preset.text-filter.content-only');
    registry.setCurrent('text-format-preset', 'preset.text-format.bubble-line');
    registry.setCurrent('scene-regex-preset', 'preset.scene-regex.stage-fields');

    const reloaded = createPresetRegistry({ storage });
    assert.equal(reloaded.snapshot().current['text-filter-preset'], 'preset.text-filter.content-only');
    assert.equal(reloaded.snapshot().current['text-format-preset'], 'preset.text-format.bubble-line');
    assert.equal(reloaded.snapshot().current['scene-regex-preset'], 'preset.scene-regex.stage-fields');
    assert.equal(reloaded.getCurrent('text-format-preset').name, 'Bubble 转对话行');
});

test('gate:presets:export-group-keeps-igs-bundle-shape', () => {
    const bundle = readJson('fixtures/presets/text-presets-import-bundle.json');
    const registry = createPresetRegistry();

    registry.importBundle(bundle);
    const exported = registry.exportGroup('text-format-preset');

    assert.equal(exported.type, 'igs-import-bundle');
    assert.equal(exported.items.length, 1);
    assert.equal(exported.items[0].type, 'text-format-preset');
});

test('message-source: paired exclusions precede include extraction and orphan markers never consume text', () => {
    const sourceFilter = { ...DEFAULT_SOURCE_FILTER, textExcludeTags: 'game' };
    for (const raw of [
        '<game><content>不显示</content></game><content>甲</game>乙</content>',
        '<content><game/>甲<game code="1">删<game>删</game>掉</game>乙</GAME ></content>',
        '<content><game id="first">甲<game>删掉</game>乙</content>',
    ]) {
        const payload = buildIgsTextPayload({ text: raw }, { sourceFilter });
        assert.equal(payload.sourceKind, 'tagged-content');
        assert.equal(payload.formattedText, '甲乙');
    }
    assert.equal(buildIgsTextPayload({ text: '<content><game>删掉</game></content>' }, { sourceFilter }).sourceKind, 'tagged-empty');
});

test('gate:igs-ui:excluded-only-message-never-renders-from-stale-reader-fallback', () => {
    const filter = { ...DEFAULT_SOURCE_FILTER, textExcludeTags: 'thinking' };
    const host = createIgsReaderHost({ global: {} });
    const opened = host.openReader({
        message: { text: '<content><thinking>不能显示</thinking></content>', visibleText: '不能显示' },
        sourceFilter: filter,
        visibleText: '不能显示',
        textSegments: ['不能显示'],
        formattedText: '不能显示',
    }, { mode: 'pc' });

    assert.equal(opened.ok, false);
    assert.equal(opened.reason, 'no-readable-text');
    assert.equal(host.getState().activeReader, null);
    host.destroy();
});

function memoryStorage() {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, writes: () => map.size };
}

test('gate:scene:mood-review-ai-classify-restores-draft-when-settings-save-throws', async () => {
    const storage = memoryStorage();
    recordMoodReview(storage, { word: '迟疑' });
    const draft = { bridge: { sceneAssets: { moodGroups: [{ label: '思考', words: [] }] } } };
    const ctx = { state: { activeSettings: { draft, asyncState: {} } },
        options: { global: { localStorage: storage, alert: () => {} }, requestMoodClassification: async () => '{"assignments":[{"word":"迟疑","group":"思考"}]}' },
        persistSettingsDraft: () => { throw new Error('storage full'); }, rerenderSettings: () => ({ ok: true }),
    };
    const result = await handleSettingsAction('mood-review-ai-classify', ctx);
    assert.equal(result.reason, 'mood-classification-failed');
    assert.deepEqual(draft.bridge.sceneAssets.moodGroups, [{ label: '思考', words: [] }]);
    assert.deepEqual(loadMoodReview(storage).map((item) => item.word), ['迟疑']);
});

function readJson(relativePath) {
    return JSON.parse(fs.readFileSync(path.join(appRoot, relativePath), 'utf8'));
}

function readText(relativePath) {
    return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

function buildStoredZip(filename, bytes) {
    const nameBytes = Buffer.from(String(filename || ''), 'utf8');
    const dataBytes = Buffer.from(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0, 12);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(dataBytes.length, 18);
    header.writeUInt32LE(dataBytes.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28);
    return Buffer.concat([header, nameBytes, dataBytes]);
}

function createFakeImageNode(url) {
    return {
        tagName: 'IMG',
        src: url,
        currentSrc: url,
        ownerDocument: null,
        className: '',
        style: {
            backgroundImage: '',
        },
        getAttribute() {
            return null;
        },
        closest() {
            return null;
        },
        querySelector() {
            return null;
        },
    };
}

function createTestMesTextRoot() {
    const children = [];
    return {
        ownerDocument: {
            createElement() {
                return createTestElement();
            },
        },
        children,
        appendChild(node) {
            node.parentNode = this;
            node.parentElement = this;
            children.push(node);
            return node;
        },
        dispatchEvent() {
            return true;
        },
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] || null;
        },
        querySelectorAll(selector) {
            const owned = children.filter((child) => {
                const hasOwnedClass = String(child.className || '').split(/\s+/).includes('igs-image-placeholder');
                const hasOwnedAttr = child.getAttribute && child.getAttribute('data-igs-image-placeholder') === '1';
                const hasLegacyClass = String(child.className || '').split(/\s+/).includes('igs-img-ph');
                return selector === '[data-igs-image-placeholder="1"], .igs-image-placeholder'
                    ? hasOwnedClass || hasOwnedAttr
                    : selector === '.igs-img-ph'
                        ? hasLegacyClass
                        : false;
            });
            return owned;
        },
    };
}

function createTestElement() {
    const attributes = new Map();
    return {
        className: '',
        style: {},
        textContent: '',
        parentNode: null,
        parentElement: null,
        setAttribute(name, value) {
            attributes.set(name, String(value));
        },
        getAttribute(name) {
            return attributes.has(name) ? attributes.get(name) : null;
        },
        remove() {
            if (!this.parentNode || !Array.isArray(this.parentNode.children)) return;
            const index = this.parentNode.children.indexOf(this);
            if (index >= 0) this.parentNode.children.splice(index, 1);
            this.parentNode = null;
            this.parentElement = null;
        },
    };
}

function createAcuDiceMock(attributes, rolls = []) {
    const calls = [];
    const queue = [...rolls];
    const lookup = (name, attribute) => {
        const key = `${name}.${attribute}`;
        return Object.prototype.hasOwnProperty.call(attributes, key) ? attributes[key] : null;
    };
    return {
        calls,
        getAttributeValue(name, attribute) { calls.push(['getAttributeValue', name, attribute]); return lookup(name, attribute); },
        async checkByCharacter(params) {
            calls.push(['checkByCharacter', params]);
            return { success: true, roll: queue.shift(), target: lookup(params.name, params.attribute) };
        },
        async contest(params) {
            calls.push(['contest', params]);
            return { left: { roll: queue.shift() }, right: { roll: queue.shift() }, winner: 'left' };
        },
    };
}

import {
    STATUS_HUD_DEFAULTS,
    buildStatusHudModel,
    listStatusHudTables,
    normalizeStatusHudSettings,
    parseMetricCell,
    resolveStatusHudScale,
    resolveStatusHudLocationScale,
} from '../src/data/shujuku/status-hud-model.js';

function createSceneInheritanceApp(floors) {
    const captured = { payload: null };
    return {
        captured,
        getState: () => ({ config: { sceneAssets: { enabled: true } } }),
        hostAdapter: {
            async getMessageById(id) {
                return floors.find((m) => m.id === Number(id)) || null;
            },
            async getAdjacentMessage(id, delta) {
                const idx = floors.findIndex((m) => m.id === Number(id));
                if (idx < 0) return null;
                return floors[idx + (Number(delta) < 0 ? -1 : 1)] || null;
            },
        },
        refresh: async () => ({ ok: true, render:{}, scene: {} }),
        igsUi: {
            openReader(payload) {
                captured.payload = payload;
                return { ok: true };
            },
        },
    };
}

function createFakeMatteDom() {
    const fakeEl = (tag) => {
        const n = {
            tagName: String(tag).toUpperCase(), children: [], attrs: {}, listeners: {}, parentNode: null, textContent: '', disabled: false, id: '',
            classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
            appendChild(c) { c.parentNode = n; n.children.push(c); return c; },
            append(...cs) { cs.forEach((c) => n.appendChild(c)); },
            removeChild(c) { n.children = n.children.filter((x) => x !== c); c.parentNode = null; },
            setAttribute(k, v) { n.attrs[k] = String(v); },
            getAttribute(k) { return Object.prototype.hasOwnProperty.call(n.attrs, k) ? n.attrs[k] : null; },
            addEventListener(t, f) { (n.listeners[t] = n.listeners[t] || []).push(f); },
            fire(t, e = {}) { for (const f of n.listeners[t] || []) f({ stopPropagation() {}, preventDefault() {}, ...e }); },
        };
        if (n.tagName === 'CANVAS') {
            n.getContext = () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData(img) { n.lastImage = img; } });
            n.getBoundingClientRect = () => ({ left: 0, top: 0, width: n.width, height: n.height });
            n.setPointerCapture = () => {};
        }
        return n;
    };
    const find = (node, id) => {
        if (node.id === id) return node;
        for (const c of node.children) { const hit = find(c, id); if (hit) return hit; }
        return null;
    };
    const win = { confirmAnswer: true, confirm() { return win.confirmAnswer; } };
    const doc = { head: fakeEl('head'), body: fakeEl('body'), createElement: fakeEl, defaultView: win };
    doc.getElementById = (id) => find(doc.head, id) || find(doc.body, id);
    return { doc, win };
}

import { d20Outcome } from '../src/choices/dice-check.js';
import { buildResultFxPlan, resultDetailOf } from '../src/visual/igs-ui/fx-result-model.js';

test('gate:choices:dice-dc-d20-local-and-unknown-params-fail-closed', async () => {
    assert.deepEqual(parseDiceCommand('检定 我 力量 DC=14'), { kind: 'd20', name: '我', attribute: 'str', dc: 14 });
    assert.equal(parseDiceCommand('检定 我 力量 dc=40').kind, 'invalid');
    assert.equal(parseDiceCommand('检定 我 灵巧 DC=14').kind, 'invalid');
    assert.equal(parseDiceCommand('检定 我 力量 DC=14 难度=困难').kind, 'invalid');
    assert.equal(parseDiceCommand('检定 我 侦查 难度=超难').kind, 'invalid');
    assert.equal(parseDiceCommand('检定 我 侦查 速度=快').kind, 'invalid');
    assert.equal(parseDiceCommand('对抗 我 力量 vs 他 力量 规则=x').kind, 'invalid');
    // 旧写法照旧走 AcuDice d100。
    assert.deepEqual(parseDiceCommand('检定 我 侦查 难度=困难 奖惩=奖励1'), { kind: 'check', name: '我', attribute: '侦查', difficulty: 1, bonus: 1, penalty: 0 });
    const mock = createAcuDiceMock({ '我.侦查': 60 }, [30]);
    const old = await resolveDiceCommand('检定 我 侦查', mock);
    assert.deepEqual([old.ok, old.detail.kind, old.roll], [true, 'check', 30]);

    // 新写法本地掷 d20，不调用 AcuDice；力量 16（+3）为主擅长，熟练 +2。
    const attr = { scores: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 }, prefs: { major: 'str', minor: 'con', weak: 'int' }, proficiency: 2 };
    const ctx = (r) => ({ random: () => r, readAbilities: async () => attr });
    const hit = await resolveDiceCommand('检定 我 力量 DC=14', null, ctx(0.5));
    assert.deepEqual([hit.ok, hit.detail.die, hit.detail.bonus, hit.detail.total, hit.detail.tier], [true, 11, 5, 16, '成功']);
    assert.ok(hit.line.includes('1d20+5=11+5=16'));
    const plan = buildResultFxPlan(resultDetailOf(hit));
    assert.deepEqual([plan.reels[0].value, plan.tone], [11, 'success']);
    assert.equal((await resolveDiceCommand('检定 我 力量 DC=30', null, ctx(0.99))).detail.tier, '大成功');
    assert.equal((await resolveDiceCommand('检定 我 力量 DC=5', null, ctx(0))).detail.tier, '大失败');
    // 非主次擅长不计熟练。
    assert.equal((await resolveDiceCommand('检定 我 魅力 DC=10', null, ctx(0.5))).detail.bonus, 0);
    assert.deepEqual(d20Outcome(9, 5, 14), { total: 14, success: true, tier: '成功' });
    // 未注入六维或读不到时不掷骰，调用方按原命令降级。
    assert.equal((await resolveDiceCommand('检定 我 力量 DC=14', null, {})).ok, false);
    assert.equal((await resolveDiceCommand('检定 我 力量 DC=14', null, { readAbilities: async () => null })).ok, false);
});

import { detachPublicApi } from '../src/api/public-api.js';
import { createWaitGamesApi, getWaitStageGamePack, subscribeWaitStageGamePack, WAIT_GAMES_GLOBAL_KEY, WAIT_GAMES_QUEUE_KEY } from '../src/visual/igs-ui/wait-stage-games-api.js';

test('spriteDisplayScale: heals sub-min corrupted values (e.g. 0.05) to 100 while preserving valid/enlarged percentages and survival sprite UI', () => {
    assert.equal(SPRITE_DISPLAY_SCALE_MIN, 10);
    // 极小小数倍率残留、非正数与非法值一律自愈回 100
    for (const bad of [0.05, '0.05', 0.5, 1, 9.99, 0, -10, NaN, Infinity, -Infinity, null, undefined, '']) {
        assert.equal(normalizeSpriteDisplayScale(bad), 100, `expected ${String(bad)} to fall back to 100`);
    }
    // 合法下限边界、常规值与放大值原样保留（不设上限）
    for (const ok of [10, 25, 80, 100, 150, 250, 300]) {
        assert.equal(normalizeSpriteDisplayScale(ok), ok);
        assert.equal(normalizeSpriteDisplayScale(String(ok)), ok);
    }

    // 单字段归一化与整体 readerSettings 归一化均自愈 0.05
    assert.equal(normalizeSettingsValue('readerSettings.spriteDisplayScale', 0.05), 100);
    assert.equal(normalizeSettingsValue('readerSettings.spriteDisplayScale', 150), 150);
    assert.equal(normalizeReaderSettings({ spriteDisplayScale: 0.05 }).spriteDisplayScale, 100);
    assert.equal(normalizeReaderSettings({ spriteDisplayScale: 180 }).spriteDisplayScale, 180);

    // 默认基准高度遇到 0.05 也不会四舍五入成 0
    assert.equal(normalizeSpriteDefaultScale(0.05), 100);
    assert.equal(normalizeSpriteDefaultScale(120), 120);

    // applySpriteDisplayScale 与 spriteStoredScale 联动
    assert.equal(applySpriteDisplayScale({ posX: 50, posY: 100, scale: 100 }, 0.05).scale, 100);
    assert.equal(applySpriteDisplayScale({ posX: 50, posY: 100, scale: 100 }, 150).scale, 150);
    assert.equal(applySpriteDisplayScale({ posX: 50, posY: 100, scale: 80 }, 25).scale, 20);
    assert.equal(spriteStoredScale(120, 0.05), 120);
    assert.equal(spriteStoredScale(150, 150), 100);

    // 生存版「立绘」设置页必须使用百分数 numberInput（带 min="10"），不能再误用 0..1 音量滑块 rangeInput
    const renderer = createSurvivalSettingsRenderer({
        normalizeUnifiedSettings: (draft) => draft,
        options: { version: 'test' },
        settingsShellHtml: new WeakMap(),
    });
    const html = renderer.renderSettingsBody('sprite', {
        bridge: {},
        readerSettings: { spriteDefaultScale: 0.05, spriteDisplayScale: 0.05 },
    });
    assert.equal(html.includes('type="range"'), false, 'survival sprite scale must not render 0..1 volume range slider');
    assert.match(html, /data-path="readerSettings\.spriteDisplayScale"[^>]*type="number"[^>]*min="10"[^>]*value="100"/);
    assert.match(html, /data-path="readerSettings\.spriteDefaultScale"[^>]*type="number"[^>]*min="10"[^>]*value="100"/);
});

import {
    WASTELAND_CHOICE_STYLE,
    WASTELAND_DIALOG_STYLE,
    WASTELAND_STEEL,
    wastelandSteel,
} from '../src/visual/igs-ui/dialog-theme-wasteland.js';

test('wasteland-rust dialog and choices use translucent 0.62 glass steel while preserving solid WASTELAND_STEEL', () => {
    assert.ok(WASTELAND_DIALOG_STYLE.includes('rgba(59,55,47,var(--igs-glass-fill-alpha,.62))'));
    assert.ok(WASTELAND_DIALOG_STYLE.includes('var(--igs-dialog-blur,none)'));
    assert.equal(WASTELAND_DIALOG_STYLE.includes('#3b372f'), false, 'dialog must not fall back to opaque solid steel');
    assert.equal(WASTELAND_DIALOG_STYLE.includes('backdrop-filter:none'), false, 'dialog must honor --igs-dialog-blur instead of forcing none');
    assert.ok(WASTELAND_DIALOG_STYLE.includes('dashed rgba(214,190,150,.18)'), 'preserves inner weld seam');
    assert.ok(WASTELAND_DIALOG_STYLE.includes('#e3ae2f'), 'preserves hazard stripe accents');

    assert.ok(WASTELAND_CHOICE_STYLE.includes('rgba(59,55,47,.68)'));
    assert.ok(WASTELAND_CHOICE_STYLE.includes('rgba(59,55,47,.78)'));
    assert.ok(WASTELAND_CHOICE_STYLE.includes('var(--igs-choice-blur,none)'));
    assert.equal(WASTELAND_CHOICE_STYLE.includes('#3b372f'), false, 'choices must not fall back to opaque solid steel');

    assert.ok(WASTELAND_STEEL.includes('#3b372f'), 'keeps solid WASTELAND_STEEL intact for non-dialog badges/banners');
    assert.equal(
        wastelandSteel('.62'),
        'linear-gradient(180deg,rgba(59,55,47,.62),rgba(42,39,34,.62) 60%,rgba(33,30,26,.62))',
    );
});



