// 内置立绘套件定义（计划第 14 节 / v3 多脸型与女性身材胸型多层缝合套件）：
// 1. wasteland-v1 (v3.0.0)：512x640 真多层废土纸娃娃自动缝合套件：
//    - base（9 套多脸型/年纪/身材胸型素体）：
//      女性 5 套：娇小少女·鹅蛋脸·平胸(18岁) / 青年女性·瓜子脸·匀称(25岁) / 丰满女性·圆润脸·丰腴(25岁) / 成熟御姐·冷艳长脸·丰满(32岁) / 中年干练女·端正脸(45岁)；
//      男性 4 套：清瘦少年·鹅蛋脸(17岁) / 青年男性·棱角脸(26岁) / 魁梧壮汉·方颌宽肩(34岁) / 年长硬汉·沧桑方脸(52岁)；
//    - outfit（7 套废土服装 + 可选脱掉外套展现贴身背心胸型）：
//      修身战术背心 / 短款皮夹克 / 粗针修身毛衣 / 战地白大褂 / 斥候防风斗篷 / 机修皮夹克 / 防寒派克大衣；
//    - hair（6 套纯净无刘海断层发型 + 6 色染色）：
//      干练短发 / 凌乱碎发 / 齐肩波波头 / 利落高马尾 / 大波浪长发 / 双麻花辫；
//    - gear（4 套眼位自适应头颈配饰）：黄铜风镜 / 防尘战术围巾 / 细框金属眼镜 / 单耳通讯耳机；
//    - 配合 recipe.body ({ height, build, bust }) 实时呈现高矮胖瘦、脸型与女性胸型差异。
// 2. tuku1-transition：图片库1 单层过渡套件（mode: 'single-layer'，零拼装开销）。

import { validateSpriteKit } from './kit-schema.js';
import { WASTELAND_V2_MANIFEST } from './wasteland-v2-manifest.js';
import { WASTELAND_V3_MANIFEST } from './wasteland-v3-manifest.js';

const WASTELAND_V2_MANIFEST_URL = new URL('../../../assets/survival-sprite-v2/sprite-kit.json', import.meta.url).href;
const WASTELAND_V3_MANIFEST_URL = new URL('../../../assets/survival-sprite-v3/sprite-kit.json', import.meta.url).href;

function resolveRelUrl(url, baseHref) {
    if (!url || typeof url !== 'string') return url;
    if (/^(?:data:|blob:|https?:\/\/|file:\/\/)/i.test(url)) return url;
    try {
        return new URL(url, baseHref).href;
    } catch {
        return url;
    }
}

export function buildWastelandV2Kit(kitVersionOverride = '') {
    return buildManifestKit(WASTELAND_V2_MANIFEST, WASTELAND_V2_MANIFEST_URL, kitVersionOverride);
}

export function buildWastelandV3Kit(kitVersionOverride = '') {
    const kit = buildManifestKit(WASTELAND_V3_MANIFEST, WASTELAND_V3_MANIFEST_URL, kitVersionOverride);
    // partRefs 是校验器派生索引，不属于可再次校验的清单字段。
    delete kit.partRefs;
    return kit;
}

const RIG_LABELS = new Map([
    ['fem_std', '标准青年'], ['fem_petite', '娇小少女'], ['fem_older', '中老年女'],
    ['masc_std', '标准青年'], ['masc_youth', '清瘦少年'], ['masc_broad', '强壮硬汉'], ['masc_older', '沧桑大叔与长老'],
]);

export function groupBasesByRig(bases) {
    const groups = new Map();
    for (const part of bases) {
        const rig = part.meta?.rig || part.rig || '其他';
        if (!groups.has(rig)) groups.set(rig, []);
        groups.get(rig).push(part);
    }
    return [...groups].map(([rig, parts]) => ({ label: `${RIG_LABELS.get(rig) || rig} · ${parts.length}`, parts }));
}

function buildManifestKit(manifest, baseHref, kitVersionOverride) {
    const raw = structuredClone(manifest);
    if (kitVersionOverride) raw.kitVersion = String(kitVersionOverride);
    if (raw.silhouetteUrl) raw.silhouetteUrl = resolveRelUrl(raw.silhouetteUrl, baseHref);
    if (raw.woundOverlays && typeof raw.woundOverlays === 'object') {
        for (const [k, v] of Object.entries(raw.woundOverlays)) {
            raw.woundOverlays[k] = resolveRelUrl(v, baseHref);
        }
    }
    for (const layer of raw.layers || []) {
        for (const part of layer.parts || []) {
            if (part.src) part.src = resolveRelUrl(part.src, baseHref);
            if (part.moodVariants && typeof part.moodVariants === 'object') {
                for (const [mk, mv] of Object.entries(part.moodVariants)) {
                    part.moodVariants[mk] = resolveRelUrl(mv, baseHref);
                }
            }
        }
    }
    const res = validateSpriteKit(raw);
    if (!res.ok) throw new Error(`Invalid built-in ${raw.kitId} kit: ${JSON.stringify(res.errors)}`);
    return res.value;
}

export const SPRITE_ART_ASSETS = Object.freeze({
    // 9 套多脸型与身材胸型素体
    baseFemPetiteFlat: new URL('../../../assets/survival-sprite/base-fem-petite-flat.webp', import.meta.url).href,
    baseFemYoung: new URL('../../../assets/survival-sprite/base-fem-young.webp', import.meta.url).href,
    baseFemCurvyRound: new URL('../../../assets/survival-sprite/base-fem-curvy-round.webp', import.meta.url).href,
    baseFemMatureFull: new URL('../../../assets/survival-sprite/base-fem-mature-full.webp', import.meta.url).href,
    baseFemOlder: new URL('../../../assets/survival-sprite/base-fem-older.webp', import.meta.url).href,
    baseYouthSlim: new URL('../../../assets/survival-sprite/base-youth-slim.webp', import.meta.url).href,
    baseMascYoung: new URL('../../../assets/survival-sprite/base-masc-young.webp', import.meta.url).href,
    baseMascBroad: new URL('../../../assets/survival-sprite/base-masc-broad.webp', import.meta.url).href,
    baseMascOlder: new URL('../../../assets/survival-sprite/base-masc-older.webp', import.meta.url).href,
    // 7 套服装（含 3 套修身配套款）
    outfitTacticalVest: new URL('../../../assets/survival-sprite/outfit-tactical-vest.webp', import.meta.url).href,
    outfitFittedJacket: new URL('../../../assets/survival-sprite/outfit-fitted-jacket.webp', import.meta.url).href,
    outfitKnitSweater: new URL('../../../assets/survival-sprite/outfit-knit-sweater.webp', import.meta.url).href,
    outfitMedic: new URL('../../../assets/survival-sprite/outfit-medic.webp', import.meta.url).href,
    outfitScout: new URL('../../../assets/survival-sprite/outfit-scout.webp', import.meta.url).href,
    outfitEngineer: new URL('../../../assets/survival-sprite/outfit-engineer.webp', import.meta.url).href,
    outfitParka: new URL('../../../assets/survival-sprite/outfit-parka.webp', import.meta.url).href,
    // 6 套纯净无刘海断层发型
    hairShort: new URL('../../../assets/survival-sprite/hair-short.webp', import.meta.url).href,
    hairMessy: new URL('../../../assets/survival-sprite/hair-messy.webp', import.meta.url).href,
    hairBob: new URL('../../../assets/survival-sprite/hair-bob.webp', import.meta.url).href,
    hairPonytail: new URL('../../../assets/survival-sprite/hair-ponytail.webp', import.meta.url).href,
    hairLongWavy: new URL('../../../assets/survival-sprite/hair-long-wavy.webp', import.meta.url).href,
    hairTwinBraid: new URL('../../../assets/survival-sprite/hair-twin-braid.webp', import.meta.url).href,
    // 4 套头颈配饰
    accGoggles: new URL('../../../assets/survival-sprite/acc-goggles.webp', import.meta.url).href,
    accScarf: new URL('../../../assets/survival-sprite/acc-scarf.webp', import.meta.url).href,
    accGlasses: new URL('../../../assets/survival-sprite/acc-glasses.webp', import.meta.url).href,
    accHeadset: new URL('../../../assets/survival-sprite/acc-headset.webp', import.meta.url).href,
    // 战伤与剪影
    woundBandage: new URL('../../../assets/survival-sprite/wound-bandage.webp', import.meta.url).href,
    silhouette: new URL('../../../assets/survival-sprite/portrait-silhouette.webp', import.meta.url).href,
    // 兼容旧引用键名
    medic: new URL('../../../assets/survival-sprite/base-fem-young.webp', import.meta.url).href,
    mechanic: new URL('../../../assets/survival-sprite/base-masc-older.webp', import.meta.url).href,
    scout: new URL('../../../assets/survival-sprite/base-youth-slim.webp', import.meta.url).href,
});

// 素体脸型/身材/精确解剖锚点/推荐配套元数据（独立于 sprite-kit.json schema，保持 v1 校验零破坏）
export const BASE_TEMPLATE_META = Object.freeze({
    fem_petite_flat: Object.freeze({
        id: 'fem_petite_flat',
        gender: 'fem',
        shortLabel: '儿童 · 鹅蛋脸',
        ageGroup: '儿童',
        faceShape: '精致鹅蛋脸',
        bustLabel: '纤细',
        defaultHeight: 'short',
        defaultBuild: 'slim',
        defaultBust: 'flat',
        crownY: 94,
        foreheadW: 141,
        earW: 149,
        eyeY: 206,
        neckW: 57,
        shoulderY: 335,
        shoulderW: 252,
        shoulderScale: 0.92,
        sleeveless: true,
        recommendedHairs: ['twin_braid', 'bob', 'ponytail'],
        recommendedOutfits: ['hoodie_worn', 'scout'],
    }),
    fem_young: Object.freeze({
        id: 'fem_young',
        gender: 'fem',
        shortLabel: '青年女性 · 瓜子脸 · 25岁',
        ageGroup: '25岁青年女性',
        faceShape: '清秀瓜子脸',
        bustLabel: '匀称适中',
        defaultHeight: 'average',
        defaultBuild: 'slim',
        defaultBust: 'medium',
        crownY: 89,
        foreheadW: 148,
        earW: 150,
        eyeY: 206,
        neckW: 62,
        shoulderY: 345,
        shoulderW: 293,
        shoulderScale: 0.98,
        sleeveless: true,
        recommendedHairs: ['ponytail', 'bob', 'long_wavy'],
        recommendedOutfits: ['medic', 'fitted_jacket', 'tactical_vest'],
    }),
    fem_curvy_round: Object.freeze({
        id: 'fem_curvy_round',
        gender: 'fem',
        shortLabel: '丰满女性 · 圆润脸 · 25岁',
        ageGroup: '25岁丰腴女性',
        faceShape: '柔和圆润脸',
        bustLabel: '丰满饱满',
        defaultHeight: 'average',
        defaultBuild: 'average',
        defaultBust: 'full',
        crownY: 99,
        foreheadW: 141,
        earW: 153,
        eyeY: 204,
        neckW: 68,
        shoulderY: 328,
        shoulderW: 304,
        shoulderScale: 1.03,
        sleeveless: true,
        recommendedHairs: ['long_wavy', 'bob', 'twin_braid'],
        recommendedOutfits: ['knit_sweater', 'fitted_jacket', 'medic'],
    }),
    fem_mature_full: Object.freeze({
        id: 'fem_mature_full',
        gender: 'fem',
        shortLabel: '成熟御姐 · 冷艳长脸 · 32岁',
        ageGroup: '32岁成熟御姐',
        faceShape: '冷艳棱角长脸',
        bustLabel: '成熟丰满',
        defaultHeight: 'tall',
        defaultBuild: 'average',
        defaultBust: 'full',
        crownY: 95,
        foreheadW: 141,
        earW: 153,
        eyeY: 204,
        neckW: 76,
        shoulderY: 340,
        shoulderW: 322,
        shoulderScale: 1.04,
        sleeveless: true,
        recommendedHairs: ['ponytail', 'long_wavy', 'short'],
        recommendedOutfits: ['fitted_jacket', 'tactical_vest', 'knit_sweater'],
    }),
    fem_older: Object.freeze({
        id: 'fem_older',
        gender: 'fem',
        shortLabel: '中年干练女 · 端正脸 · 45岁',
        ageGroup: '45岁成熟女性',
        faceShape: '沉稳端正脸',
        bustLabel: '匀称适中',
        defaultHeight: 'average',
        defaultBuild: 'average',
        defaultBust: 'medium',
        crownY: 95,
        foreheadW: 143,
        earW: 149,
        eyeY: 203,
        neckW: 77,
        shoulderY: 334,
        shoulderW: 345,
        shoulderScale: 1.04,
        sleeveless: false,
        recommendedHairs: ['bob', 'short', 'ponytail'],
        recommendedOutfits: ['medic', 'knit_sweater'],
    }),
    youth_slim: Object.freeze({
        id: 'youth_slim',
        gender: 'masc',
        shortLabel: '少年清瘦 · 小鹅蛋脸 · 17岁',
        ageGroup: '17岁清瘦少年',
        faceShape: '清瘦少年脸',
        bustLabel: '',
        defaultHeight: 'short',
        defaultBuild: 'slim',
        defaultBust: '',
        crownY: 108,
        foreheadW: 131,
        earW: 139,
        eyeY: 207,
        neckW: 61,
        shoulderY: 338,
        shoulderW: 288,
        shoulderScale: 0.90,
        sleeveless: false,
        recommendedHairs: ['messy', 'short'],
        recommendedOutfits: ['parka'],
    }),
    masc_young: Object.freeze({
        id: 'masc_young',
        gender: 'masc',
        shortLabel: '青年男性 · 俊朗棱角脸 · 26岁',
        ageGroup: '26岁青年男性',
        faceShape: '俊朗棱角脸',
        bustLabel: '',
        defaultHeight: 'average',
        defaultBuild: 'average',
        defaultBust: '',
        crownY: 83,
        foreheadW: 150,
        earW: 162,
        eyeY: 199,
        neckW: 94,
        shoulderY: 332,
        shoulderW: 412,
        shoulderScale: 1.08,
        sleeveless: false,
        recommendedHairs: ['short', 'messy'],
        recommendedOutfits: ['engineer', 'parka'],
    }),
    masc_broad: Object.freeze({
        id: 'masc_broad',
        gender: 'masc',
        shortLabel: '魁梧硬汉 · 方颌宽肩 · 34岁',
        ageGroup: '34岁魁梧男性',
        faceShape: '刚毅方颌脸',
        bustLabel: '',
        defaultHeight: 'tall',
        defaultBuild: 'stocky',
        defaultBust: '',
        crownY: 90,
        foreheadW: 141,
        earW: 157,
        eyeY: 202,
        neckW: 115,
        shoulderY: 332,
        shoulderW: 443,
        shoulderScale: 1.16,
        sleeveless: false,
        recommendedHairs: ['short', 'messy'],
        recommendedOutfits: ['engineer', 'parka'],
    }),
    masc_older: Object.freeze({
        id: 'masc_older',
        gender: 'masc',
        shortLabel: '年长硬汉 · 沧桑方脸 · 52岁',
        ageGroup: '52岁年长男性',
        faceShape: '沧桑宽方脸',
        bustLabel: '',
        defaultHeight: 'average',
        defaultBuild: 'stocky',
        defaultBust: '',
        crownY: 98,
        foreheadW: 143,
        earW: 157,
        eyeY: 202,
        neckW: 115,
        shoulderY: 324,
        shoulderW: 453,
        shoulderScale: 1.18,
        sleeveless: false,
        recommendedHairs: ['short', 'messy'],
        recommendedOutfits: ['engineer', 'parka'],
    }),
});

export const OUTFIT_TEMPLATE_META = Object.freeze({
    tactical_vest: Object.freeze({
        id: 'tactical_vest',
        category: 'fitted',
        baseClipMode: 'rolled_sleeves',
        bustResponsive: true,
        baseWidthClass: 'fem',
        intrinsicW: 294,
    }),
    fitted_jacket: Object.freeze({
        id: 'fitted_jacket',
        category: 'fitted',
        baseClipMode: 'open_collar',
        bustResponsive: true,
        baseWidthClass: 'fem',
        intrinsicW: 295,
    }),
    knit_sweater: Object.freeze({
        id: 'knit_sweater',
        category: 'fitted',
        baseClipMode: 'standard',
        bustResponsive: true,
        baseWidthClass: 'fem',
        intrinsicW: 289,
    }),
    medic: Object.freeze({
        id: 'medic',
        category: 'fem',
        baseClipMode: 'standard',
        bustResponsive: true,
        baseWidthClass: 'fem',
        intrinsicW: 317,
    }),
    scout: Object.freeze({
        id: 'scout',
        category: 'fem',
        baseClipMode: 'standard',
        bustResponsive: false,
        baseWidthClass: 'fem',
        intrinsicW: 316,
    }),
    engineer: Object.freeze({
        id: 'engineer',
        category: 'heavy',
        baseClipMode: 'standard',
        bustResponsive: false,
        baseWidthClass: 'masc',
        intrinsicW: 434,
    }),
    parka: Object.freeze({
        id: 'parka',
        category: 'heavy',
        baseClipMode: 'standard',
        bustResponsive: false,
        baseWidthClass: 'masc',
        intrinsicW: 425,
    }),
});

export function buildWastelandV1Kit(versionOverride = '4.0.0') {
    const raw = {
        version: 1,
        kitId: 'wasteland-v1',
        kitVersion: String(versionOverride),
        name: '废土避难所多脸型身材缝合套件 v3',
        mode: 'layered',
        width: 512,
        height: 640,
        silhouetteUrl: SPRITE_ART_ASSETS.silhouette,
        woundOverlays: {
            minor: SPRITE_ART_ASSETS.woundBandage,
            major: SPRITE_ART_ASSETS.woundBandage,
            critical: SPRITE_ART_ASSETS.woundBandage,
        },
        palettes: {
            hair: ['#231f20', '#4a3528', '#7d6243', '#7f8389', '#73382c', '#2f3a44'],
            outfit: ['#5f5345', '#445247', '#3a424c', '#6e493b', '#524b42', '#7a7265'],
        },
        layers: [
            {
                id: 'base',
                label: '脸型、年纪与身材素体',
                zIndex: 10,
                required: true,
                tintable: false,
                parts: [
                    {
                        id: 'fem_petite_flat',
                        meta: { gender: 'fem' },
                        label: '娇小少女（18岁 · 鹅蛋脸 · 纤细平胸）',
                        src: SPRITE_ART_ASSETS.baseFemPetiteFlat,
                        weight: 9,
                        keywords: ['少女', '娇小', '平胸', '鹅蛋脸', '萝莉', '小姑娘', '纤细女孩', '十八岁'],
                        tags: ['fem', 'young', 'slim', 'flat-bust', 'oval-face'],
                    },
                    {
                        id: 'fem_young',
                        meta: { gender: 'fem' },
                        label: '青年女性（25岁 · 瓜子脸 · 匀称适中）',
                        src: SPRITE_ART_ASSETS.baseFemYoung,
                        weight: 10,
                        keywords: ['女', '青年女', '姑娘', '医生', '护士', '瓜子脸', '林医生', '白露', '林晚'],
                        tags: ['fem', 'young', 'medium-bust', 'pointed-face'],
                    },
                    {
                        id: 'fem_curvy_round',
                        meta: { gender: 'fem' },
                        label: '丰满女性（25岁 · 圆润脸 · 丰腴饱满）',
                        src: SPRITE_ART_ASSETS.baseFemCurvyRound,
                        weight: 9,
                        keywords: ['丰满', '丰腴', '饱满', '圆脸', '圆润脸', '大胸', '曲线', '肉感', '温柔女'],
                        tags: ['fem', 'young', 'full-bust', 'round-face'],
                    },
                    {
                        id: 'fem_mature_full',
                        meta: { gender: 'fem' },
                        label: '成熟御姐（32岁 · 冷艳长脸 · 成熟丰满）',
                        src: SPRITE_ART_ASSETS.baseFemMatureFull,
                        weight: 9,
                        keywords: ['御姐', '冷艳', '高挑女', '长脸', '成熟丰满', '女队长', '大姐姐', '三十岁女'],
                        tags: ['fem', 'mature', 'full-bust', 'angular-face'],
                    },
                    {
                        id: 'fem_older',
                        meta: { gender: 'fem' },
                        label: '中年干练女（45岁 · 端正脸 · 沉稳）',
                        src: SPRITE_ART_ASSETS.baseFemOlder,
                        weight: 8,
                        keywords: ['中年女', '阿姨', '大姐', '四十', '年长女', '老练女'],
                        tags: ['fem', 'older', 'medium-bust', 'steady-face'],
                    },
                    {
                        id: 'youth_slim',
                        meta: { gender: 'masc' },
                        label: '少年清瘦（17岁 · 小鹅蛋脸 · 纤细）',
                        src: SPRITE_ART_ASSETS.baseYouthSlim,
                        weight: 8,
                        keywords: ['少年', '阿七', '十几岁', '清瘦男', '瘦弱少年', '男孩'],
                        tags: ['masc', 'youth', 'slim'],
                    },
                    {
                        id: 'masc_young',
                        meta: { gender: 'masc' },
                        label: '青年男性（26岁 · 棱角脸 · 精干）',
                        src: SPRITE_ART_ASSETS.baseMascYoung,
                        weight: 10,
                        keywords: ['男', '青年男', '小伙', '工兵', '精干', '冷静男'],
                        tags: ['masc', 'young'],
                    },
                    {
                        id: 'masc_broad',
                        meta: { gender: 'masc' },
                        label: '魁梧硬汉（34岁 · 方颌宽肩 · 壮硕）',
                        src: SPRITE_ART_ASSETS.baseMascBroad,
                        weight: 9,
                        keywords: ['魁梧', '宽肩', '肌肉', '方脸', '方颌', '硬汉', '退伍老兵', '壮硕男', '敦实', '三十', '三十多岁', '三十二', '三十五'],
                        tags: ['masc', 'mature', 'stocky', 'square-jaw'],
                    },
                    {
                        id: 'masc_older',
                        meta: { gender: 'masc' },
                        label: '年长硬汉（52岁 · 沧桑方脸 · 敦实）',
                        src: SPRITE_ART_ASSETS.baseMascOlder,
                        weight: 9,
                        keywords: ['老陶', '老周', '大叔', '老人', '五十', '六十', '年长', '胡茬', '壮汉', '配电房老人'],
                        tags: ['masc', 'older', 'stocky'],
                    },
                ],
            },
            {
                id: 'outfit',
                label: '废土服装',
                zIndex: 20,
                required: false,
                tintable: true,
                paletteKey: 'outfit',
                parts: [
                    {
                        id: 'tactical_vest',
                        meta: { gender: 'fem', baseWidthClass: 'fem' },
                        label: '修身暗绿战术背心与束带',
                        src: SPRITE_ART_ASSETS.outfitTacticalVest,
                        weight: 10,
                        keywords: ['战术背心', '修身', '束带', '轻甲', '女兵', '女斥候', '干练'],
                        tags: ['fitted', 'fem-friendly'],
                    },
                    {
                        id: 'fitted_jacket',
                        meta: { gender: 'fem', baseWidthClass: 'fem' },
                        label: '短款做旧修身皮夹克',
                        src: SPRITE_ART_ASSETS.outfitFittedJacket,
                        weight: 10,
                        keywords: ['短款夹克', '修身皮衣', '女皮夹克', '机车', '御姐', '飒爽'],
                        tags: ['fitted', 'fem-friendly'],
                    },
                    {
                        id: 'knit_sweater',
                        meta: { gender: 'fem', baseWidthClass: 'fem' },
                        label: '粗针修身高领毛衣与挎带',
                        src: SPRITE_ART_ASSETS.outfitKnitSweater,
                        weight: 10,
                        keywords: ['毛衣', '高领', '针织', '柔和', '丰满', '居家', '避难所'],
                        tags: ['fitted', 'fem-friendly'],
                    },
                    {
                        id: 'medic',
                        meta: { gender: 'fem', baseWidthClass: 'fem' },
                        label: '战地白大褂与急救背带',
                        src: SPRITE_ART_ASSETS.outfitMedic,
                        weight: 10,
                        keywords: ['医生', '医护', '急救', '药', '诊所', '护士', '白大褂', '听诊器'],
                        tags: ['medic'],
                    },
                    {
                        id: 'scout',
                        meta: { gender: 'fem', baseWidthClass: 'fem' },
                        label: '暗绿防风斗篷与胸挂',
                        src: SPRITE_ART_ASSETS.outfitScout,
                        weight: 10,
                        keywords: ['斥候', '侦察', '斗篷', '拾荒', '轻装', '潜行'],
                        tags: ['scout'],
                    },
                    {
                        id: 'engineer',
                        meta: { gender: 'masc', baseWidthClass: 'masc' },
                        label: '做旧机修工装皮夹克',
                        src: SPRITE_ART_ASSETS.outfitEngineer,
                        weight: 10,
                        keywords: ['工兵', '技师', '机械', '木工', '老陶', '皮夹克', '工装', '扳手'],
                        tags: ['engineer'],
                    },
                    {
                        id: 'parka',
                        meta: { gender: 'masc', baseWidthClass: 'masc' },
                        label: '厚绒防寒求生派克大衣',
                        src: SPRITE_ART_ASSETS.outfitParka,
                        weight: 10,
                        keywords: ['大衣', '防寒', '寒流', '派克', '厚棉', '风雪', '守卫'],
                        tags: ['parka'],
                    },
                ],
            },
            {
                id: 'hair',
                label: '发型与发色',
                zIndex: 30,
                required: true,
                tintable: true,
                paletteKey: 'hair',
                parts: [
                    {
                        id: 'short',
                        meta: { gender: 'unisex' },
                        label: '干练层次短发',
                        src: SPRITE_ART_ASSETS.hairShort,
                        weight: 11,
                        keywords: ['短发', '利落', '寸头', '干练', '老陶'],
                        tags: ['short-hair', 'unisex-hair'],
                    },
                    {
                        id: 'messy',
                        meta: { gender: 'unisex' },
                        label: '风尘凌乱碎发',
                        src: SPRITE_ART_ASSETS.hairMessy,
                        weight: 10,
                        keywords: ['凌乱', '碎发', '蓬乱', '拾荒', '阿七'],
                        tags: ['messy-hair', 'unisex-hair'],
                    },
                    {
                        id: 'bob',
                        meta: { gender: 'fem' },
                        label: '齐肩微乱波波头',
                        src: SPRITE_ART_ASSETS.hairBob,
                        weight: 10,
                        keywords: ['齐肩', '中发', '披肩', '波波头'],
                        tags: ['bob-hair', 'fem-hair'],
                    },
                    {
                        id: 'ponytail',
                        meta: { gender: 'fem' },
                        label: '利落高马尾',
                        src: SPRITE_ART_ASSETS.hairPonytail,
                        weight: 10,
                        keywords: ['马尾', '束发', '高马尾', '林医生'],
                        tags: ['long-hair', 'fem-hair'],
                    },
                    {
                        id: 'long_wavy',
                        meta: { gender: 'fem' },
                        label: '披肩大波浪长发',
                        src: SPRITE_ART_ASSETS.hairLongWavy,
                        weight: 10,
                        keywords: ['长发', '波浪', '卷发', '大波浪', '御姐', '丰满'],
                        tags: ['long-hair', 'fem-hair'],
                    },
                    {
                        id: 'twin_braid',
                        meta: { gender: 'fem' },
                        label: '双麻花辫（空气刘海）',
                        src: SPRITE_ART_ASSETS.hairTwinBraid,
                        weight: 9,
                        keywords: ['麻花辫', '双辫', '双马尾', '辫子', '少女', '娇小'],
                        tags: ['braid-hair', 'fem-hair'],
                    },
                ],
            },
            {
                id: 'gear',
                label: '头颈配饰',
                zIndex: 40,
                required: false,
                tintable: false,
                parts: [
                    {
                        id: 'goggles',
                        label: '额头黄铜风镜',
                        src: SPRITE_ART_ASSETS.accGoggles,
                        weight: 10,
                        keywords: ['风镜', '护目镜', '焊镜', '技师', '工兵'],
                        excludes: ['gear:glasses'],
                    },
                    {
                        id: 'scarf',
                        label: '防尘战术围巾',
                        src: SPRITE_ART_ASSETS.accScarf,
                        weight: 12,
                        keywords: ['围巾', '风沙', '防尘', '面巾', '寒流'],
                    },
                    {
                        id: 'glasses',
                        label: '细框金属眼镜',
                        src: SPRITE_ART_ASSETS.accGlasses,
                        weight: 9,
                        keywords: ['眼镜', '医生', '斯文', '学者', '林医生'],
                        excludes: ['gear:goggles'],
                    },
                    {
                        id: 'headset',
                        label: '单耳战术通讯器',
                        src: SPRITE_ART_ASSETS.accHeadset,
                        weight: 8,
                        keywords: ['耳机', '通讯', '电台', '斥候', '侦察'],
                    },
                ],
            },
        ],
    };
    const res = validateSpriteKit(raw);
    if (!res.ok) throw new Error(`Invalid built-in wasteland-v1 kit: ${JSON.stringify(res.errors)}`);
    return res.value;
}

export function buildTuku1TransitionKit(entries = []) {
    const customParts = Array.isArray(entries) && entries.length
        ? entries.map((e, idx) => ({
            id: String(e.id || `tuku_${idx + 1}`),
            label: String(e.label || e.name || `过渡立绘 #${idx + 1}`),
            src: String(e.src || e.url || ''),
            weight: Number.isInteger(e.weight) ? e.weight : 10,
            keywords: Array.isArray(e.keywords) ? e.keywords : [],
            meta: { gender: e.meta?.gender || e.gender || '' },
            moodVariants: e.moodVariants && typeof e.moodVariants === 'object' ? e.moodVariants : {},
        }))
        : [
            { id: 'tuku_medic', label: '图片库1 · 青年女', src: SPRITE_ART_ASSETS.baseFemYoung, weight: 10, keywords: ['医护'], meta: { gender: 'fem' } },
            { id: 'tuku_mechanic', label: '图片库1 · 年长硬汉', src: SPRITE_ART_ASSETS.baseMascOlder, weight: 10, keywords: ['技师', '老陶'], meta: { gender: 'masc' } },
            { id: 'tuku_scout', label: '图片库1 · 少年清瘦', src: SPRITE_ART_ASSETS.baseYouthSlim, weight: 10, keywords: ['斥候', '少年'], meta: { gender: 'masc' } },
        ];

    const raw = {
        version: 1,
        kitId: 'tuku1-transition',
        kitVersion: '2.0.0',
        name: '图片库1 单层过渡套件',
        mode: 'single-layer',
        width: 512,
        height: 640,
        silhouetteUrl: SPRITE_ART_ASSETS.silhouette,
        layers: [
            {
                id: 'portrait',
                label: '整图立绘',
                zIndex: 10,
                required: true,
                tintable: false,
                parts: customParts,
            },
        ],
    };
    const res = validateSpriteKit(raw);
    if (!res.ok) throw new Error(`Invalid tuku1-transition kit: ${JSON.stringify(res.errors)}`);
    return res.value;
}
