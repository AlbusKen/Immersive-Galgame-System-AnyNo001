// 内置立绘套件定义（计划第 14 节）：
// 1. wasteland-v1：废土拼装立绘标准 v1 套件（多层规范 + 关键词 + requires/excludes 约束 + 调色盘 + 正规 WebP 过渡原画与剪影）；
// 2. tuku1-transition：图片库1 单层过渡套件（mode: 'single-layer'，零拼装开销，支持直接承接整张角色立绘）。

import { validateSpriteKit } from './kit-schema.js';

export const SPRITE_ART_ASSETS = Object.freeze({
    medic: new URL('../../../assets/survival-sprite/portrait-medic.webp', import.meta.url).href,
    mechanic: new URL('../../../assets/survival-sprite/portrait-mechanic.webp', import.meta.url).href,
    scout: new URL('../../../assets/survival-sprite/portrait-scout.webp', import.meta.url).href,
    silhouette: new URL('../../../assets/survival-sprite/portrait-silhouette.webp', import.meta.url).href,
});

export function buildWastelandV1Kit(versionOverride = '1.0.0') {
    const raw = {
        version: 1,
        kitId: 'wasteland-v1',
        kitVersion: String(versionOverride),
        name: '废土避难所标准套件 v1',
        mode: 'layered',
        width: 512,
        height: 512,
        silhouetteUrl: SPRITE_ART_ASSETS.silhouette,
        palettes: {
            outfit: ['#6e5c47', '#4a5547', '#5b4338', '#3c464f', '#756651'],
            accent: ['#e3ae2f', '#c26536', '#8ca48d', '#9b4a42'],
        },
        layers: [
            {
                id: 'base',
                label: '角色底版',
                zIndex: 10,
                required: true,
                tintable: true,
                paletteKey: 'outfit',
                parts: [
                    {
                        id: 'medic',
                        label: '战地医护',
                        src: SPRITE_ART_ASSETS.medic,
                        weight: 10,
                        keywords: ['医生', '医护', '护士', '短发', '白衣', '冷静'],
                        tags: ['fem', 'medic'],
                    },
                    {
                        id: 'mechanic',
                        label: '废土技师',
                        src: SPRITE_ART_ASSETS.mechanic,
                        weight: 10,
                        keywords: ['技师', '机械', '护目镜', '胡茬', '夹克', '爽朗'],
                        tags: ['masc', 'tech'],
                    },
                    {
                        id: 'scout',
                        label: '荒原斥候',
                        src: SPRITE_ART_ASSETS.scout,
                        weight: 10,
                        keywords: ['斥候', '侦察', '马尾', '围巾', '冷峻', '敏锐'],
                        tags: ['fem', 'scout'],
                    },
                ],
            },
            {
                id: 'gear',
                label: '随身装备',
                zIndex: 20,
                required: false,
                tintable: false,
                parts: [
                    {
                        id: 'medkit_strap',
                        label: '急救挂包',
                        src: '',
                        weight: 10,
                        keywords: ['急救', '医药', '听诊器'],
                        requires: ['base:medic'],
                    },
                    {
                        id: 'goggles_brass',
                        label: '黄铜风镜',
                        src: '',
                        weight: 10,
                        keywords: ['风镜', '护目镜', '焊镜'],
                        excludes: ['base:medic'],
                    },
                    {
                        id: 'tactical_scarf',
                        label: '防尘战术巾',
                        src: '',
                        weight: 12,
                        keywords: ['围巾', '面罩', '风沙'],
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
            moodVariants: e.moodVariants && typeof e.moodVariants === 'object' ? e.moodVariants : {},
        }))
        : [
            { id: 'tuku_medic', label: '图片库1 · 医护', src: SPRITE_ART_ASSETS.medic, weight: 10, keywords: ['医护', '短发'] },
            { id: 'tuku_mechanic', label: '图片库1 · 技师', src: SPRITE_ART_ASSETS.mechanic, weight: 10, keywords: ['技师', '护目镜'] },
            { id: 'tuku_scout', label: '图片库1 · 斥候', src: SPRITE_ART_ASSETS.scout, weight: 10, keywords: ['斥候', '马尾'] },
        ];

    const raw = {
        version: 1,
        kitId: 'tuku1-transition',
        kitVersion: '1.0.0',
        name: '图片库1 单层过渡套件',
        mode: 'single-layer',
        width: 512,
        height: 512,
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
