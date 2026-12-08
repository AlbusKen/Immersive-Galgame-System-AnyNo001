import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { applySentencePaging, buildIgsTextPayload } from '../src/scene/message-source.js';
import { applyReaderSnapshotToDom, buildFallbackReaderOverlay } from '../src/visual/igs-ui/reader-dom-render.js';
import {
    PROTAGONIST_CREATOR_ROOT_ID,
    createProtagonistCreatorPanel,
} from '../src/visual/survival/protagonist-creator.js';
import { verifySurvivalBundleAssets } from '../scripts/build-survival.js';

function createMinimalReaderSnapshot({ segments, currentIndex = 0, mode = 'fullscreen' }) {
    const displayText = segments[currentIndex] || '';
    return {
        messageId: 'm-round4',
        mode,
        classes: ['igs-stage', `igs-mode-${mode}`],
        input: { placeholder: '输入行动…' },
        readerSettings: {
            fontSize: 16,
            glassOpacity: 0.78,
            toolbarDock: 'top',
            toolbarSplit: 'top',
            inputPlacement: 'dialog',
            typewriter: { enabled: false },
            tts: { enabled: false, provider: 'system', narratorApi: { enabled: false } },
            voiceBark: { enabled: false },
            audioMaster: { enabled: false },
            bgm: { enabled: false },
            ambientSound: { enabled: false },
            weatherFx: { enabled: false },
            stageShake: { enabled: false },
            combatExpansion: { enabled: false },
            statusHud: { enabled: false },
            _sceneAssets: { enabled: true },
        },
        content: {
            segments,
            currentIndex,
            displayText,
            text: displayText,
            fullText: segments.join('\n'),
            textType: 'narration',
            speaker: '',
            backgroundImage: '',
            spriteImage: '',
            castSprites: [],
            imageExpectedCount: 0,
            imageBoundCount: 0,
        },
    };
}

test('1.3 VN sentence paging: narration containing Chinese colon is not misclassified as dialogue speaker', () => {
    const narration = '傍晚的风刮过废墟：残墙发出响声。远处传来闷响。';
    const paged = applySentencePaging(narration, {
        narrationOnly: true,
        splitNarration: true,
        dialogueAndThought: true,
    });
    assert.deepEqual(paged.split('\n'), [
        '傍晚的风刮过废墟：残墙发出响声。',
        '远处传来闷响。',
    ]);

    const punctuatedPrefix = '天色渐暗，废墟里：残墙发出响声。远处传来闷响。';
    assert.deepEqual(
        applySentencePaging(punctuatedPrefix, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: true,
        }).split('\n'),
        ['天色渐暗，废墟里：残墙发出响声。', '远处传来闷响。'],
    );

    const longPrefix = '这是一段超过十个字的纯旁白叙述前缀：第一句。第二句。';
    assert.deepEqual(
        applySentencePaging(longPrefix, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: true,
        }).split('\n'),
        ['这是一段超过十个字的纯旁白叙述前缀：第一句。', '第二句。'],
    );

    // 正常短角色名与方括号角色名仍正常识别为说话人
    const shortSpeaker = '林野：走吧。天黑前要赶回营地。';
    assert.equal(
        applySentencePaging(shortSpeaker, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: false,
        }),
        shortSpeaker,
        'short unbracketed speaker line must remain intact when dialogueAndThought is false',
    );
    assert.deepEqual(
        applySentencePaging(shortSpeaker, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: true,
        }).split('\n'),
        ['林野：走吧。', '林野：天黑前要赶回营地。'],
    );

    const bracketedSpeaker = '[林野]：走吧。天黑前要赶回营地。';
    assert.equal(
        applySentencePaging(bracketedSpeaker, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: false,
        }),
        bracketedSpeaker,
    );
    assert.deepEqual(
        applySentencePaging(bracketedSpeaker, {
            narrationOnly: true,
            splitNarration: true,
            dialogueAndThought: true,
        }).split('\n'),
        ['[林野]：走吧。', '[林野]：天黑前要赶回营地。'],
    );

    // 全链路 buildIgsTextPayload 校验
    const payload = buildIgsTextPayload(
        `<content>${narration}\n[林野]：走吧。天黑了。</content>`,
        {
            sourceFilter: { enabled: true, textIncludeTags: 'content' },
            sceneAssets: { enabled: true },
            sentencePaging: true,
            dialogueSentencePaging: true,
        },
    );
    assert.deepEqual(payload.textSegments, [
        '傍晚的风刮过废墟：残墙发出响声。',
        '远处传来闷响。',
        '[林野]：走吧。',
        '[林野]：天黑了。',
    ]);
});

test('1.3 non-last-page does not render #igs-page-guide and preserves R16 controls hiding', () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const doc = dom.window.document;
    const root = buildFallbackReaderOverlay(doc);
    doc.body.appendChild(root);

    const segments = ['第一页旁白。', '第二页旁白。', '第三页末页旁白。'];
    const current = {
        hidden: false,
        turnOffset: 0,
        toolbarCollapsed: true,
        inputValue: '',
        toastMessage: '',
        controller: {
            submit: async () => {},
            toggleHidden: () => {},
        },
    };

    try {
        const snap1 = createMinimalReaderSnapshot({ segments, currentIndex: 0 });
        current.snapshot = snap1;
        applyReaderSnapshotToDom(root, snap1, current, {
            handleReaderAction: () => {},
        });

        const controls = root.querySelector('.igs-controls');
        assert.ok(controls, '.igs-controls must exist');
        assert.equal(controls.style.display, 'none', 'R16: .igs-controls must stay hidden on non-last pages');
        assert.equal(root.querySelector('#igs-page-guide'), null, '#igs-page-guide must not be rendered on non-last pages');
        assert.equal(root.querySelector('#igs-page-guide-skip'), null, '#igs-page-guide-skip must not be rendered on non-last pages');

        // 切至末页后：.igs-controls 自然唤醒显示，且仍无 #igs-page-guide
        const snapLast = createMinimalReaderSnapshot({ segments, currentIndex: 2 });
        current.snapshot = snapLast;
        applyReaderSnapshotToDom(root, snapLast, current, {
            handleReaderAction: () => {},
        });
        assert.equal(root.querySelector('#igs-page-guide'), null, '#igs-page-guide must not exist on last page');
        assert.equal(root.querySelector('#igs-page-guide-skip'), null, '#igs-page-guide-skip must not exist on last page');
        assert.equal(controls.style.display, '', '.igs-controls must become visible on last page');
    } finally {
        dom.window.close();
    }
});

test('1.4 protagonist-creator isolates hidden overlay with inert=true and aria-hidden="true"', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const fakeKit = {
        kitId: 'wasteland-v2',
        name: '废土写实厚涂',
        silhouetteUrl: '',
        palettes: { hair: ['#231f20'], outfit: [] },
        layers: [
            { id: 'base', label: '素体', parts: [{ id: 'masc_young', label: '青年男性' }] },
            { id: 'hair', label: '发型', parts: [{ id: 'messy', label: '碎发' }] },
            { id: 'outfit', label: '服装', parts: [{ id: 'engineer', label: '工兵夹克' }] },
            { id: 'gear', label: '配饰', parts: [{ id: 'goggles', label: '护目镜' }] },
        ],
    };
    const spriteProvider = {
        getDefaultKitId: () => 'wasteland-v2',
        getKit: () => fakeKit,
        listKits: () => [fakeKit],
        resolveAsync: async () => ({ url: 'data:image/png;base64,AA==', source: 'stub' }),
    };

    const panel = createProtagonistCreatorPanel({
        global: dom.window,
        spriteProvider,
    });

    try {
        const opened = await panel.open({ scenario: 'shelter', difficulty: 'standard' });
        assert.equal(opened.ok, true);
        const root = dom.window.document.getElementById(PROTAGONIST_CREATOR_ROOT_ID);
        assert.ok(root, 'protagonist creator root should be mounted');
        assert.equal(root.getAttribute('data-open'), '1');
        assert.equal(root.inert, false);
        assert.equal(root.hasAttribute('inert'), false);
        assert.equal(root.hasAttribute('aria-hidden'), false);
        assert.ok(root.querySelectorAll('.igs-pc-chip').length > 0, 'creator should render .igs-pc-chip elements');

        panel.close();
        assert.equal(root.getAttribute('data-open'), '0');
        assert.equal(root.inert, true);
        assert.equal(root.hasAttribute('inert'), true);
        assert.equal(root.getAttribute('aria-hidden'), 'true');

        await panel.open({ scenario: 'shelter', difficulty: 'standard' });
        assert.equal(root.getAttribute('data-open'), '1');
        assert.equal(root.inert, false);
        assert.equal(root.hasAttribute('inert'), false);
        assert.equal(root.hasAttribute('aria-hidden'), false);
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('1.4 verifySurvivalBundleAssets passes when all referenced survival assets exist and throws listing missing paths', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igs-surv-assets-'));
    try {
        for (const rel of [
            'survival-camp/icon-food.webp',
            'survival-bg/camp-dusk.webp',
            'survival-cards/strike-01.webp',
        ]) {
            const abs = path.join(tmpDir, rel);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, Buffer.from('RIFFxxxxWEBP'));
        }

        const bundleComplete = [
            'const a = "./survival-camp/icon-food.webp";',
            'const aDup = "./survival-camp/icon-food.webp";',
            'const b = new URL("./survival-bg/camp-dusk.webp", import.meta.url);',
            'const c = \'./survival-cards/strike-01.webp\';',
        ].join('\n');

        const okResult = verifySurvivalBundleAssets(bundleComplete, tmpDir);
        assert.deepEqual(okResult, { ok: true, checked: 3 });

        // 存在 0 字节空文件或缺失文件时必须抛错并列出文件名
        const zeroBytePath = path.join(tmpDir, 'survival-bg/empty-bg.webp');
        fs.writeFileSync(zeroBytePath, Buffer.alloc(0));
        const bundleMissing = [
            bundleComplete,
            'const m1 = "./survival-camp/missing-icon.webp";',
            'const m2 = "./survival-cards/missing-card.webp";',
            'const m3 = "./survival-bg/empty-bg.webp";',
        ].join('\n');

        assert.throws(
            () => verifySurvivalBundleAssets(bundleMissing, tmpDir),
            (err) => {
                assert.ok(err instanceof Error);
                assert.ok(err.message.includes('survival-camp/missing-icon.webp'), `expected missing-icon in: ${err.message}`);
                assert.ok(err.message.includes('survival-cards/missing-card.webp'), `expected missing-card in: ${err.message}`);
                assert.ok(err.message.includes('survival-bg/empty-bg.webp'), `expected empty-bg in: ${err.message}`);
                return true;
            },
        );
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
