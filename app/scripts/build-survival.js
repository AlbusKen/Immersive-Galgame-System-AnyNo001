import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentHash, fontSliceName, readSliceManifest, renderSliceFontFaces } from './font-slices.js';
import { externalizeSkinAssets, verifySkinAssets } from './skin-assets.js';
import { STICKER_SETS } from '../src/stickers/sticker-catalog.js';
import { SURVIVAL_BGM_FILES } from '../src/survival/survival-bgm-catalog.js';

const appRoot = path.resolve(import.meta.dirname, '..');
const srcRoot = path.join(appRoot, 'src');
const distRoot = path.join(appRoot, 'dist');
const entryFile = path.join(srcRoot, 'index-survival.js');
const stampFile = path.join(appRoot, '.cache', 'build-stamps.json');
const packageJson = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
const survivalVersion = `${packageJson.version}-survival`;
const SURVIVAL_BUNDLE_ASSET_RE = /\/((?:survival-camp|survival-bg|survival-cards|survival-enemies)\/[\w.-]+\.webp|survival-bgm\/[\w.-]+\.mp3)/g;
const RELEASE_STICKER_SETS = [STICKER_SETS.daimao, STICKER_SETS.nga];

export function verifySurvivalBundleAssets(bundleText, targetDistRoot = distRoot, release = false) {
    const source = String(bundleText || '');
    const referenced = new Set();
    for (const match of source.matchAll(SURVIVAL_BUNDLE_ASSET_RE)) {
        referenced.add(match[1]);
    }
    if (source.includes('survival-bgm-catalog.js')) {
        for (const file of SURVIVAL_BGM_FILES) {
            if (!referenced.has(`survival-bgm/${file}`)) throw new Error(`Survival BGM URL missing: ${file}`);
        }
    }
    // bundle 只写入表情目录基址，stickerImageUrl 在运行时拼接清单中的文件名。
    if (release) {
        for (const { id, items } of RELEASE_STICKER_SETS) {
            for (const { file } of items) referenced.add(`stickers/${id}/${file}`);
        }
        for (const match of source.matchAll(/\/(voice\/[\w.-]+\.mp3)/g)) referenced.add(match[1]);
    }
    const missing = [];
    for (const relPath of referenced) {
        const absPath = path.join(targetDistRoot, relPath);
        if (!fs.existsSync(absPath) || fs.statSync(absPath).size === 0) {
            missing.push(`./${relPath}`);
        }
    }
    if (missing.length) {
        throw new Error(`Survival bundle assets missing (${missing.length}): ${missing.join(', ')}`);
    }
    return { ok: true, checked: referenced.size };
}

// 生存版构建期 alias 规则：把被裁剪模块替换为 app/src/stubs/* 下的 fail-closed 桩，
// 并把设置分页/模板/搜索/工具栏替换为生存版精简实现，原上游模块零改动。
const WRAPPER_PASSTHROUGH = new Map([
    ['survival/settings-host-render-survival.js', 'visual/igs-ui/settings-host-render.js'],
    ['survival/settings-search-survival.js', 'visual/igs-ui/settings-search.js'],
    ['survival/original-reader-source-survival.js', 'visual/igs-ui/original-reader-source.js'],
    ['survival/tavern-helper-adapter-survival.js', 'host/tavern-helper-adapter.js'],
    ['survival/zero-layer-message-host.js', 'host/illustration-message-host.js'],
    ['survival/reader-sprite-asset-survival.js', 'visual/igs-ui/reader-sprite-asset.js'],
    ['survival/asset-match-survival.js', 'scene/asset-match.js'],
]);

const SURVIVAL_UI_ALIASES = new Map([
    ['visual/igs-ui/settings-pages.js', 'survival/settings-pages.js'],
    ['visual/igs-ui/settings-tabs.js', 'survival/settings-tabs.js'],
    ['visual/igs-ui/settings-host-render.js', 'survival/settings-host-render-survival.js'],
    ['visual/igs-ui/settings-search.js', 'survival/settings-search-survival.js'],
    ['visual/igs-ui/original-reader-source.js', 'survival/original-reader-source-survival.js'],
    ['visual/igs-ui/reader-sprite-asset.js', 'survival/reader-sprite-asset-survival.js'],
    ['visual/igs-ui/onboarding-guide-controller.js', 'stubs/onboarding-disabled.js'],
    ['bgm/default-bgm-pack.js', 'stubs/builtin-asset-packs.js'],
    ['backgrounds/default-background-pack.js', 'stubs/builtin-asset-packs.js'],
    ['scene/asset-match.js', 'survival/asset-match-survival.js'],
    ['scene/fx-packs.js', 'survival/fx-packs-survival.js'],
    // s06 零层物理写入禁令与逻辑源替代
    ['combat/floor-note.js', 'survival/floor-note-survival.js'],
    ['host/combat-chat-record.js', 'survival/combat-outbox-adapter.js'],
    ['host/points-floor-record.js', 'survival/points-floor-record-survival.js'],
    ['host/tavern-helper-adapter.js', 'survival/tavern-helper-adapter-survival.js'],
    ['host/illustration-message-host.js', 'survival/zero-layer-message-host.js'],
    ['host/secondary-llm.js', 'survival/secondary-llm-survival.js'],
    ['visual/igs-ui/rewind.js', 'survival/rewind-survival.js'],
]);

const DISABLED_STUB_RULES = [
    [/^generated-images\//, 'stubs/generated-images.js'],
    [/^media\/(?:cg-|illustration-|generated-asset-store\.js$|asset-thumb-store\.js$|tavern-generated-assets\.js$|tavern-illustrations\.js$|tavern-map-images\.js$|tavern-photos\.js$|photo-album\.js$|alpha-matte\.js$|matte-|reference-image-reader\.js$)/, 'stubs/media-disabled.js'],
    [/^visual\/igs-ui\/live2d-/, 'stubs/live2d.js'],
    [/^(?:visual\/igs-ui\/(?:cg-gallery-panel|cg-library-view|cg-consistency-action|cg-portrait|settings-event-cg|asset-review-panel|item-image-viewer|sprite-matte-editor|settings-image-prompt-|settings-prompt-kinds|settings-nai-quota|settings-artist-library|settings-external-sprite-dna|settings-outfit-actions)|core\/(?:item-cg-services|character-reference-recovery|story-outfit-runtime))/, 'stubs/cg-gallery.js'],
    [/^(?:visual\/igs-ui\/map-(?:panel|light-layers|basemap-styles|viewport)|visual\/map-gen\/|data\/shujuku\/map-)/, 'stubs/map-panel.js'],
    [/^(?:visual\/igs-ui\/(?:my-phone|peek-phone|phone-focus|phone-sense|storm-phone|storm-style|spam-sms)|scene\/spam-sms)/, 'stubs/phone.js'],
    [/^(?:api\/feed-api\.js$|scene\/feed-|visual\/igs-ui\/feed-)/, 'stubs/feed.js'],
    [/^visual\/igs-ui\/(?:danmaku-|live-)/, 'stubs/danmaku.js'],
    [/^visual\/igs-ui\/romance-/, 'stubs/romance.js'],
    [/^(?:visual\/igs-ui\/(?:wait-stage-|scmj\/|riichi-points-settlement\.js$)|plugins\/wait-stage-games-entry\.js$|scene\/points\/(?:game|mahjong)-points-round\.js$)/, 'stubs/wait-stage.js'],
    [/^(?:core\/origin-runtime\.js$|data\/shujuku\/origin-store\.js$|scene\/origin\/|visual\/igs-ui\/origin-)/, 'stubs/origin.js'],
    [/^visual\/igs-ui\/forum-/, 'stubs/forum.js'],
    [/^(?:api\/dlc-api\.js$|visual\/igs-ui\/dlc-|mods\/)/, 'stubs/dlc-mods.js'],
];

const FORBIDDEN_SURVIVAL_SIGNATURES = [
    'nai-official-client',
    'igs-cg-index',
    'live2d-model-store',
    'wait-stage-mahjong',
    'scmj/xzdd-factory',
    'forum-reader-layer',
    'origin-economy',
    'map-panel-style',
    'my-phone-fields',
    'cg-gallery-panel',
    'danmaku-audience',
    'romance-intimate-runtime',
];

function resolveSurvivalTarget(fromFile, resolvedAbs) {
    const fromRel = path.relative(srcRoot, fromFile).replace(/\\/g, '/');
    const targetRel = path.relative(srcRoot, resolvedAbs).replace(/\\/g, '/');

    if (WRAPPER_PASSTHROUGH.get(fromRel) === targetRel) {
        return resolvedAbs;
    }
    if (SURVIVAL_UI_ALIASES.has(targetRel)) {
        return path.join(srcRoot, SURVIVAL_UI_ALIASES.get(targetRel));
    }
    for (const [pattern, stubRel] of DISABLED_STUB_RULES) {
        if (pattern.test(targetRel)) {
            return path.join(srcRoot, stubRel);
        }
    }
    return resolvedAbs;
}

export async function runSurvivalBuild({
    assetBase = process.env.IGS_SURVIVAL_ASSET_BASE || './',
    fontBase = process.env.IGS_SURVIVAL_FONT_BASE || './',
    outDir = distRoot,
} = {}) {
    assetBase = assetBase.replace(/\/?$/, '/');
    fontBase = fontBase.replace(/\/?$/, '/');
    const release = URL.canParse(assetBase) && URL.canParse(fontBase);
    const targetDistRoot = path.resolve(outDir);
    const assetRoot = release ? path.join(appRoot, 'release', 'assets') : targetDistRoot;
    const fontRoot = fontBase === './' ? './fonts/' : fontBase;
    fs.mkdirSync(targetDistRoot, { recursive: true });
    const stamps = readStamps();
    const graph = buildModuleGraph(entryFile);
    verifyGraphExports(graph);
    const compiled = renderBundle(graph, moduleId(entryFile));

// 素材路径改写：只改写生存版实际引用到的素材，不强制要求已被裁剪的地图/小游戏资源。
const VOICE_ASSET_RE = /(?:\.\.?\/)+assets\/voice\/([\w.-]+\.mp3)/g;
const withVoice = compiled.replace(VOICE_ASSET_RE, (_match, file) => `${assetBase}voice/${file}`);

const ENEMY_ATLAS_ASSET_RE = /(?:\.\.?\/)+assets\/combat-enemy-atlas\/([\w.-]+\.webp)/g;
const withEnemyAtlas = withVoice.replace(ENEMY_ATLAS_ASSET_RE, (_match, file) => `${assetBase}enemy-atlas/${file}`);

const COMBAT_VFX_ASSET_RE = /(?:\.\.?\/)+assets\/combat-vfx\/([a-z0-9-]+\/[\w.-]+\.webp)/g;
const withCombatVfx = withEnemyAtlas.replace(COMBAT_VFX_ASSET_RE, (_match, rel) => `${assetBase}combat-vfx/${rel}`);

const STICKER_ASSET_RE = /(?:\.\.?\/)+assets\/stickers\/(daimao|nga)\//g;
const withStickers = withCombatVfx.replace(STICKER_ASSET_RE, (_match, dir) => `${assetBase}stickers/${dir}/`);

const SURVIVAL_CAMP_ASSET_RE = /(?:\.\.?\/)+assets\/survival-camp\/([\w.-]+\.webp)/g;
const withSurvivalCamp = withStickers.replace(SURVIVAL_CAMP_ASSET_RE, (_match, file) => `${assetBase}survival-camp/${file}`);

const SURVIVAL_SPRITE_ASSET_RE = /(?:\.\.?\/)+assets\/survival-sprite\/([\w.-]+\.webp)/g;
const withSurvivalSprite = withSurvivalCamp.replace(SURVIVAL_SPRITE_ASSET_RE, (_match, file) => `${assetBase}survival-sprite/${file}`);

const SURVIVAL_SPRITE_V2_ASSET_RE = /(?:\.\.?\/)+assets\/survival-sprite-v2\//g;
const withSurvivalSpriteV2 = withSurvivalSprite.replace(SURVIVAL_SPRITE_V2_ASSET_RE, () => `${assetBase}survival-sprite-v2/`);

const SURVIVAL_SPRITE_V3_ASSET_RE = /(?:\.\.?\/)+assets\/survival-sprite-v3\//g;
const withSurvivalSpriteV3 = withSurvivalSpriteV2.replace(SURVIVAL_SPRITE_V3_ASSET_RE, () => `${assetBase}survival-sprite-v3/`);

const SURVIVAL_BG_ASSET_RE = /(?:\.\.?\/)+assets\/survival-bg\/([\w.-]+\.webp)/g;
const withSurvivalBg = withSurvivalSpriteV3.replace(SURVIVAL_BG_ASSET_RE, (_match, file) => `${assetBase}survival-bg/${file}`);

const SURVIVAL_CARDS_ASSET_RE = /(?:\.\.?\/)+assets\/survival-cards\/([\w.-]+\.webp)/g;
const withSurvivalCards = withSurvivalBg.replace(SURVIVAL_CARDS_ASSET_RE, (_match, file) => `${assetBase}survival-cards/${file}`);
const SURVIVAL_ENEMIES_ASSET_RE = /(?:\.\.?\/)+assets\/survival-enemies\/([\w.-]+\.webp)/g;
const withSurvivalEnemies = withSurvivalCards.replace(SURVIVAL_ENEMIES_ASSET_RE, (_match, file) => `${assetBase}survival-enemies/${file}`);
const withSurvivalBgm = withSurvivalEnemies.replace(/(?:\.\.?\/)+assets\/bgm\/([\w.-]+\.mp3)/g,
    (_match, file) => `${assetBase}survival-bgm/${file}`);
const bgmDir = path.join(assetRoot, 'survival-bgm');
fs.mkdirSync(bgmDir, { recursive: true });
for (const file of SURVIVAL_BGM_FILES) {
    fs.copyFileSync(path.join(appRoot, 'assets', 'bgm', file), path.join(bgmDir, file));
}

for (const folder of ['survival-camp', 'survival-sprite', 'survival-bg', 'survival-cards', 'survival-enemies']) {
    const srcDir = path.join(appRoot, 'assets', folder);
    const dstDir = path.join(assetRoot, folder);
    if (fs.existsSync(srcDir)) {
        fs.mkdirSync(dstDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
            fs.copyFileSync(path.join(srcDir, entry.name), path.join(dstDir, entry.name));
        }
    }
}

// 清单使用相对路径，保留套件目录结构。
for (const folder of ['survival-sprite-v2', 'survival-sprite-v3']) {
    const srcDir = path.join(appRoot, 'assets', folder);
    if (fs.existsSync(srcDir)) {
        fs.cpSync(srcDir, path.join(assetRoot, folder), {
            recursive: true,
            filter: file => fs.statSync(file).isDirectory() || /\.(png|json|webp)$/.test(file),
        });
    }
}

// 随包复制敌人图集与战斗命中特效（供真实 IGS 战斗前端开箱即用，零额外下载）
{
    const atlasSrc = path.join(appRoot, 'assets', 'combat-enemy-atlas');
    const atlasDst = path.join(assetRoot, 'enemy-atlas');
    if (fs.existsSync(atlasSrc)) {
        fs.mkdirSync(atlasDst, { recursive: true });
        for (const entry of fs.readdirSync(atlasSrc, { withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
            fs.copyFileSync(path.join(atlasSrc, entry.name), path.join(atlasDst, entry.name));
        }
    }
    const vfxSrc = path.join(appRoot, 'assets', 'combat-vfx');
    const vfxDst = path.join(assetRoot, 'combat-vfx');
    if (fs.existsSync(vfxSrc)) {
        const copyTree = (from, to) => {
            fs.mkdirSync(to, { recursive: true });
            for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
                const srcPath = path.join(from, entry.name);
                const dstPath = path.join(to, entry.name);
                if (entry.isDirectory()) copyTree(srcPath, dstPath);
                else if (entry.isFile() && entry.name.endsWith('.webp')) fs.copyFileSync(srcPath, dstPath);
            }
        };
        copyTree(vfxSrc, vfxDst);
    }
}

if (release) {
    fs.cpSync(path.join(appRoot, 'assets', 'voice'), path.join(assetRoot, 'voice'), { recursive: true });
    for (const { id } of RELEASE_STICKER_SETS) {
        const folder = path.join('stickers', id);
        fs.cpSync(path.join(appRoot, 'assets', folder), path.join(assetRoot, folder), { recursive: true });
    }
}

const skinAssets = await externalizeSkinAssets(withSurvivalBgm, { srcRoot, distRoot: assetRoot, assetBase, cache: stamps });
const bundle = inlineTypewriterAudio(skinAssets.bundle);

// 生存版 CSS：复用字体声明和舞台基础布局规则。
const roundedFontWeights = [300, 400, 500, 700];
const dialogFontAssets = [
    { family: 'IGS-MaShanZheng', file: 'MaShanZheng-Regular.woff2', weight: 400, style: 'normal', format: 'woff2' },
    { family: 'IGS-ZhiMangXing', file: 'ZhiMangXing-Regular.woff2', weight: 400, style: 'normal', format: 'woff2' },
    { family: 'IGS-PangMen', file: 'PangMenZhengDao-CuShu.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'LXGW WenKai', file: 'LXGWWenKai-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'LXGW WenKai', file: 'LXGWWenKai-Light.ttf', weight: 300, style: 'normal', format: 'truetype' },
    { family: 'LXGW WenKai Lite', file: 'LXGWWenKaiLite-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'LXGW Neo ZhiSong', file: 'LXGWNeoZhiSong.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'LXGW Neo XiHei', file: 'LXGWNeoXiHei.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'Source Han Sans CN', file: 'SourceHanSansCN-Medium.otf', weight: 400, style: 'normal', format: 'opentype' },
    { family: 'Huiwen Mincho', file: 'HuiwenMincho.otf', weight: 400, style: 'normal', format: 'opentype' },
    { family: 'Tsanger YuYang', file: 'TsangerYuYangT-W05.woff2', weight: 400, style: 'normal', format: 'woff2' },
    { family: 'Smiley Sans', file: 'SmileySans-Oblique.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'ZCOOL KuaiLe', file: 'ZCOOLKuaiLe-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'Yozai', file: 'Yozai-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'ChillRoundF', file: 'ChillRoundFRegular.otf', weight: 400, style: 'normal', format: 'opentype' },
    { family: 'ChillRoundF', file: 'ChillRoundFBold.otf', weight: 700, style: 'normal', format: 'opentype' },
    { family: 'Cinzel', file: 'Cinzel-Variable.ttf', weight: '100 900', style: 'normal', format: 'truetype' },
    { family: 'Great Vibes', file: 'GreatVibes-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'Pinyon Script', file: 'PinyonScript-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'Quicksand', file: 'Quicksand-Variable.ttf', weight: '300 700', style: 'normal', format: 'truetype' },
    { family: 'Caveat', file: 'Caveat-Variable.ttf', weight: '400 700', style: 'normal', format: 'truetype' },
    { family: 'IM Fell English SC', file: 'IMFellEnglishSC-Regular.ttf', weight: 400, style: 'normal', format: 'truetype' },
    { family: 'IGS Oswald', file: 'Oswald-Variable.woff2', weight: '200 700', style: 'normal', format: 'woff2' },
];
const classicFontAssets = [
    { family: 'Source Han Serif CN', file: 'SourceHanSerifCN-Regular.otf', weight: 400, style: 'normal', format: 'opentype' },
    { family: 'Cormorant Garamond', file: 'CormorantGaramond-Regular.woff2', weight: 400, style: 'normal', format: 'woff2' },
    { family: 'Cormorant Garamond', file: 'CormorantGaramond-Italic.woff2', weight: 400, style: 'italic', format: 'woff2' },
];
const fontSliceManifestDir = path.join(srcRoot, 'visual', 'igs-ui', 'assets', 'font-slices');
const bundledFontAssets = [
    ...roundedFontWeights.map((weight) => ({ family: 'IGS Rounded', file: `nowar-rounded-bliz-${weight}.ttf`, weight, style: 'normal', format: 'truetype' })),
    ...dialogFontAssets,
    ...classicFontAssets,
];
const slicedFonts = new Map();
for (const asset of bundledFontAssets) {
    const sliceManifest = readSliceManifest(fontSliceManifestDir, asset.file);
    if (sliceManifest) slicedFonts.set(asset.file, { manifest: sliceManifest, css: renderSliceFontFaces(asset, sliceManifest.slices) });
}
const hostedFontStylesheets = ['https://fontsapi.zeoseven.com/88/main/result.css'];
const css = [
    ...hostedFontStylesheets.map((url) => `@import url("${url}");`),
    ...[...slicedFonts].map(([file, sliced]) => `@import url("${fontRoot}${fontSliceName(file)}/font.css?v=${contentHash(sliced.css)}");`),
    ...bundledFontAssets.filter(({ file }) => !slicedFonts.has(file)).map(({ family, file, weight, style, format }) => `@font-face { font-family: "${family}"; font-style: ${style}; font-weight: ${weight}; font-display: swap; src: url("${fontRoot}${file}") format("${format}"); }`),
    '.igs-stage { position: relative; width: 100%; height: 100%; min-height: 320px; overflow: hidden; background: #0b0d12; }',
    '.igs-background-layer, .igs-generated-layer, .igs-effect-layer, .igs-character-layer, .igs-avatar-layer, .igs-dialogue-layer, .igs-hud-layer, .igs-choice-layer, .igs-system-layer { position: absolute; inset: 0; }',
    '.igs-dialogue-layer { left: 0; right: 0; bottom: 0; width: 100%; min-height: 96px; padding: 24px; }',
    '.igs-toolbar { display: flex; gap: 8px; padding: 6px; border-radius: 8px; }',
    'html.igs-survival-active .acu-zero-layer-body { display: none !important; }',
    '',
].join('\n');

const manifest = {
    name: 'Immersive Galgame System (Survival)',
    version: survivalVersion,
    entry: 'igs-survival.bundle.js',
    style: 'igs-survival.bundle.css',
};

const minified = await minifyBundle(bundle);
fs.writeFileSync(path.join(targetDistRoot, 'igs-survival.bundle.debug.js'), bundle, 'utf8');
fs.writeFileSync(path.join(targetDistRoot, 'igs-survival.bundle.js'), minified, 'utf8');
fs.writeFileSync(path.join(targetDistRoot, 'igs-survival.bundle.css'), css, 'utf8');
fs.writeFileSync(path.join(targetDistRoot, 'manifest-survival.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

if (bundle.includes('__IGS_TYPEWRITER_AUDIO__')) {
    throw new Error('Survival build output contains unresolved typewriter audio placeholders.');
}
verifySkinAssets(bundle, assetRoot);
verifySurvivalBundleAssets(bundle, assetRoot, release);

for (const name of ['igs-survival.bundle.js', 'igs-survival.bundle.debug.js', 'igs-survival.bundle.css', 'manifest-survival.json']) {
    const file = path.join(targetDistRoot, name);
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
        throw new Error(`Survival build output is missing or empty: ${name}`);
    }
}

for (const mod of graph.values()) {
    const rel = path.relative(srcRoot, mod.file).replace(/\\/g, '/');
    for (const [pattern] of DISABLED_STUB_RULES) {
        if (pattern.test(rel)) {
            throw new Error(`Survival module graph leaked forbidden module: ${rel}`);
        }
    }
}
for (const signature of FORBIDDEN_SURVIVAL_SIGNATURES) {
    if (minified.includes(signature)) {
        throw new Error(`Survival bundle leaked forbidden stubbed signature: ${signature}`);
    }
}
if (/^\s*import\s/m.test(minified) || minified.includes("from '../src/index")) {
    throw new Error('Survival build output must be self-contained and must not import app/src modules at runtime.');
}

if (targetDistRoot === distRoot) {
    fs.mkdirSync(path.dirname(stampFile), { recursive: true });
    fs.writeFileSync(stampFile, `${JSON.stringify(stamps, null, 1)}\n`, 'utf8');
}

console.log(`build:survival generated (${graph.size} modules, ${(minified.length / 1024).toFixed(1)} KB minified)`);
}

const isDirectExecution = Boolean(
    process.argv[1]
    && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)),
);
if (isDirectExecution) {
    await runSurvivalBuild();
}

function readStamps() {
    try { return JSON.parse(fs.readFileSync(stampFile, 'utf8')); }
    catch { return {}; }
}

function buildModuleGraph(rootFile) {
    const modules = new Map();
    visit(rootFile);
    return modules;

    function visit(file) {
        const absolute = path.resolve(file);
        const id = moduleId(absolute);
        if (modules.has(id)) return;
        const source = fs.readFileSync(absolute, 'utf8').replace(/\r\n?/g, '\n');
        const dependencies = extractDependencies(source).map((request) => resolveLocalModule(absolute, request));
        modules.set(id, { id, file: absolute, source, dependencies });
        for (const dependency of dependencies) {
            visit(dependency.file);
        }
    }
}

function verifyGraphExports(modules) {
    const exportedById = new Map();
    for (const mod of modules.values()) {
        exportedById.set(mod.id, new Set(collectExportNames(mod)));
    }
    // 透传 export * from '...'
    let changed = true;
    while (changed) {
        changed = false;
        for (const mod of modules.values()) {
            const set = exportedById.get(mod.id);
            const starRe = /^\s*export\s+\*\s+from\s+['"]([^'"]+)['"];\s*$/gm;
            let match;
            while ((match = starRe.exec(mod.source))) {
                const resolved = resolveLocalModule(mod.file, match[1]);
                for (const name of exportedById.get(resolved.id) || []) {
                    if (name !== 'default' && !set.has(name)) {
                        set.add(name);
                        changed = true;
                    }
                }
            }
        }
    }
    const missing = [];
    const namedImportRe = /^\s*import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];\s*$/gm;
    const namedReExportRe = /^\s*export\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];\s*$/gm;
    for (const mod of modules.values()) {
        for (const regex of [namedImportRe, namedReExportRe]) {
            regex.lastIndex = 0;
            let match;
            while ((match = regex.exec(mod.source))) {
                const resolved = resolveLocalModule(mod.file, match[2]);
                const targetExports = exportedById.get(resolved.id) || new Set();
                for (const pair of parseSpecifierPairs(match[1])) {
                    if (!targetExports.has(pair.imported)) {
                        missing.push(`${mod.id} imports '${pair.imported}' from ${resolved.id} (missing export)`);
                    }
                }
            }
        }
    }
    if (missing.length) {
        throw new Error(`Survival build missing exports (${missing.length}):\n${missing.join('\n')}`);
    }
}

function collectExportNames(mod) {
    const names = [];
    const src = mod.source;
    for (const m of src.matchAll(/^\s*export\s+(?:async\s+function|function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
        names.push(m[1]);
    }
    for (const m of src.matchAll(/^\s*export\s+\{([^}]*)\}(?:\s+from\s+['"][^'"]+['"])?;\s*$/gm)) {
        for (const pair of parseSpecifierPairs(m[1])) names.push(pair.exported);
    }
    for (const m of src.matchAll(/^\s*export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"][^'"]+['"];\s*$/gm)) {
        names.push(m[1]);
    }
    if (/^\s*export\s+default\s/m.test(src)) names.push('default');
    return names;
}

function renderBundle(graphMap, entryId) {
    const transformed = [];
    let entryExports = [];
    for (const mod of graphMap.values()) {
        const result = transformModule(mod);
        if (mod.id === entryId) entryExports = result.exportNames;
        transformed.push([
            `__igsRegister(${JSON.stringify(mod.id)}, function(module, exports, require) {`,
            result.code,
            '});',
        ].join('\n'));
    }

    const exportNames = Array.from(new Set(entryExports)).filter((name) => name !== 'default').sort();
    const publicConstants = exportNames
        .map((name) => `const ${name} = __igsEntry[${JSON.stringify(name)}];`)
        .join('\n');
    const publicExport = exportNames.length ? `export { ${exportNames.join(', ')} };\n` : '';

    return [
        '// Generated by app/scripts/build-survival.js. Do not edit this file directly.',
        `// IGS version: ${survivalVersion}`,
        `const __IGS_SURVIVAL_VERSION__ = ${JSON.stringify(survivalVersion)};`,
        'const __igsModules = new Map();',
        'const __igsCache = new Map();',
        'function __igsRegister(id, factory) { __igsModules.set(id, factory); }',
        'function __igsDefine(target, name, getter) { Object.defineProperty(target, name, { enumerable: true, get: getter }); }',
        'function __igsReExport(target, source, pairs) { for (const pair of pairs) __igsDefine(target, pair[1], () => source[pair[0]]); }',
        'function __igsReExportAll(target, source) { for (const key of Object.keys(source)) { if (key !== "default" && !Object.prototype.hasOwnProperty.call(target, key)) __igsDefine(target, key, () => source[key]); } }',
        'function __igsRequire(id) {',
        '    if (__igsCache.has(id)) return __igsCache.get(id).exports;',
        '    const factory = __igsModules.get(id);',
        '    if (!factory) throw new Error(`IGS survival module not found: ${id}`);',
        '    const module = { exports: {} };',
        '    __igsCache.set(id, module);',
        '    factory(module, module.exports, __igsRequire);',
        '    return module.exports;',
        '}',
        ...transformed,
        `const __igsEntry = __igsRequire(${JSON.stringify(entryId)});`,
        publicConstants,
        'const __igsGlobalObject = globalThis.window || globalThis;',
        'if (__igsGlobalObject && __igsGlobalObject.IGS_AUTO_BOOTSTRAP !== false && !__igsGlobalObject.IGS && typeof bootstrapIGS === "function") {',
        '    bootstrapIGS({ global: __igsGlobalObject });',
        '}',
        publicExport + 'export default __igsEntry;',
        '',
    ].join('\n');
}

async function minifyBundle(source) {
    const esbuild = await import('esbuild');
    const result = await esbuild.transform(source, { minify: true, format: 'esm', legalComments: 'eof', charset: 'utf8' });
    const header = source.split('\n').slice(0, 2).join('\n');
    return `${header}\n${result.code}`;
}

function inlineTypewriterAudio(source) {
    const names = ['dududu.ogg', 'keyboard.ogg'];
    let result = source;
    for (const name of names) {
        const placeholder = `__IGS_TYPEWRITER_AUDIO__${name}__`;
        if (!result.includes(placeholder)) continue;
        const file = path.join(srcRoot, 'visual', 'igs-ui', 'assets', 'audio', `typewriter-${name}`);
        if (!fs.existsSync(file)) throw new Error(`Typewriter audio asset is missing: ${file}`);
        const bytes = fs.readFileSync(file);
        result = result.replaceAll(placeholder, `data:audio/ogg;base64,${bytes.toString('base64')}`);
    }
    return result;
}

function transformModule(mod) {
    const exportNames = [];
    const localExportNames = [];
    let importCounter = 0;
    let code = mod.source;

    code = code.replace(/^\s*import\s+['"]([^'"]+)['"];\s*$/gm, (_match, request) => {
        const resolved = resolveLocalModule(mod.file, request);
        return `require(${JSON.stringify(resolved.id)});`;
    });

    code = code.replace(/^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];\s*$/gm, (_match, clause, request) => {
        const resolved = resolveLocalModule(mod.file, request);
        return renderImportClause(clause, resolved.id);
    });

    code = code.replace(/^\s*export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];\s*$/gm, (_match, nsName, request) => {
        const resolved = resolveLocalModule(mod.file, request);
        exportNames.push(nsName);
        importCounter += 1;
        return `const __igsReExportNs${importCounter} = require(${JSON.stringify(resolved.id)});\n__igsDefine(exports, ${JSON.stringify(nsName)}, () => __igsReExportNs${importCounter});`;
    });

    code = code.replace(/^\s*export\s+\*\s+from\s+['"]([^'"]+)['"];\s*$/gm, (_match, request) => {
        const resolved = resolveLocalModule(mod.file, request);
        importCounter += 1;
        return `const __igsReExportAll${importCounter} = require(${JSON.stringify(resolved.id)});\n__igsReExportAll(exports, __igsReExportAll${importCounter});`;
    });

    code = code.replace(/^\s*export\s+\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"];\s*$/gm, (_match, specifierText, request) => {
        const resolved = resolveLocalModule(mod.file, request);
        const pairs = parseSpecifierPairs(specifierText);
        for (const pair of pairs) exportNames.push(pair.exported);
        importCounter += 1;
        return `const __igsReExportSource${importCounter} = require(${JSON.stringify(resolved.id)});\n__igsReExport(exports, __igsReExportSource${importCounter}, ${JSON.stringify(pairs.map((pair) => [pair.imported, pair.exported]))});`;
    });

    code = code.replace(/^\s*export\s+(async\s+function|function|class)\s+([A-Za-z_$][\w$]*)/gm, (_match, kind, name) => {
        exportNames.push(name);
        localExportNames.push(name);
        return `${kind} ${name}`;
    });

    code = code.replace(/^\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (_match, kind, name) => {
        exportNames.push(name);
        localExportNames.push(name);
        return `${kind} ${name}`;
    });

    code = code.replace(/^\s*export\s+\{([\s\S]*?)\};\s*$/gm, (_match, specifierText) => {
        const pairs = parseSpecifierPairs(specifierText);
        for (const pair of pairs) exportNames.push(pair.exported);
        return pairs.map((pair) => `__igsDefine(exports, ${JSON.stringify(pair.exported)}, () => ${pair.imported});`).join('\n');
    });

    const localExports = Array.from(new Set(localExportNames));
    if (localExports.length) {
        code += `\n${localExports.map((name) => `__igsDefine(exports, ${JSON.stringify(name)}, () => ${name});`).join('\n')}`;
    }

    if (/^\s*(import|export)\s/m.test(code)) {
        throw new Error(`Unsupported module syntax remains in ${path.relative(appRoot, mod.file)}`);
    }

    return { code, exportNames: Array.from(new Set(exportNames)) };
}

function renderImportClause(clause, targetId) {
    const normalized = String(clause || '').trim();
    if (!normalized) return `require(${JSON.stringify(targetId)});`;
    if (normalized.startsWith('{')) {
        return `const { ${renderDestructuring(parseSpecifierPairs(normalized.slice(1, -1)))} } = require(${JSON.stringify(targetId)});`;
    }
    if (normalized.startsWith('* as ')) {
        const name = normalized.slice(5).trim();
        return `const ${name} = require(${JSON.stringify(targetId)});`;
    }
    const commaIndex = normalized.indexOf(',');
    if (commaIndex >= 0) {
        const defaultName = normalized.slice(0, commaIndex).trim();
        const namedClause = normalized.slice(commaIndex + 1).trim();
        const lines = [`const ${defaultName} = require(${JSON.stringify(targetId)}).default;`];
        if (namedClause.startsWith('{')) {
            lines.push(`const { ${renderDestructuring(parseSpecifierPairs(namedClause.slice(1, -1)))} } = require(${JSON.stringify(targetId)});`);
        }
        return lines.join('\n');
    }
    return `const ${normalized} = require(${JSON.stringify(targetId)}).default;`;
}

function renderDestructuring(pairs) {
    return pairs.map((pair) => pair.imported === pair.exported ? pair.imported : `${pair.imported}: ${pair.exported}`).join(', ');
}

function parseSpecifierPairs(text) {
    return String(text || '')
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const pieces = part.split(/\s+as\s+/);
            const imported = pieces[0].trim();
            const exported = (pieces[1] || pieces[0]).trim();
            return { imported, exported };
        });
}

function extractDependencies(source) {
    const dependencies = [];
    collect(/^\s*import\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"];\s*$/gm);
    collect(/^\s*import\s+['"]([^'"]+)['"];\s*$/gm);
    collect(/^\s*export\s+\{[\s\S]*?\}\s+from\s+['"]([^'"]+)['"];\s*$/gm);
    collect(/^\s*export\s+\*(?:\s+as\s+[A-Za-z_$][\w$]*)?\s+from\s+['"]([^'"]+)['"];\s*$/gm);
    return dependencies;

    function collect(regex) {
        let match = regex.exec(source);
        while (match) {
            dependencies.push(match[1]);
            match = regex.exec(source);
        }
    }
}

function resolveLocalModule(fromFile, request) {
    if (!request.startsWith('.')) {
        throw new Error(`Survival build does not support external dependency ${request} in ${path.relative(appRoot, fromFile)}`);
    }
    const rawResolved = path.resolve(path.dirname(fromFile), request);
    if (!rawResolved.startsWith(srcRoot)) {
        throw new Error(`Survival build dependency escapes src/: ${request} in ${path.relative(appRoot, fromFile)}`);
    }
    const target = resolveSurvivalTarget(fromFile, rawResolved);
    return { file: target, id: moduleId(target) };
}

function moduleId(file) {
    return path.relative(appRoot, file).replace(/\\/g, '/');
}
