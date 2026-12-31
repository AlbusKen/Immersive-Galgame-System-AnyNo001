// 战斗特效主题模型与光栅美术素材索引：
// 初始方案（initial）的特效模型（去除卡通与手绘 SVG 几何风），直接引用 app/assets/combat-vfx/<套组>/<部位>.webp 光栅纹理；initial 使用 veil 套组与 common 通用纹理。
// 必须保留完整字面量路径，供 app/scripts/build.js 识别并同步输出至 dist/combat-vfx/。

// 生存宿主也返回 initial，不能用皮肤键区分。只在废土容器内使用营地美术包。
export const WASTELAND_HOST = '[data-combat-theme="wasteland"]';
export const isWasteland = (el) => Boolean(el?.closest?.(WASTELAND_HOST));
export const WASTELAND_FX = Object.freeze({
    slash: new URL('../../../assets/survival-camp/fx-slash.webp', import.meta.url).href,
    blunt: new URL('../../../assets/survival-camp/fx-blunt.webp', import.meta.url).href,
    gun: new URL('../../../assets/survival-camp/fx-gun.webp', import.meta.url).href,
    blast: new URL('../../../assets/survival-camp/fx-blast.webp', import.meta.url).href,
    shield: new URL('../../../assets/survival-camp/fx-shield.webp', import.meta.url).href,
});

export const COMBAT_VFX_PACKS = Object.freeze({
    veil: Object.freeze({
        slash: new URL('../../../assets/combat-vfx/veil/slash.webp', import.meta.url).href,
        burst: new URL('../../../assets/combat-vfx/veil/burst.webp', import.meta.url).href,
        shield: new URL('../../../assets/combat-vfx/veil/shield.webp', import.meta.url).href,
        shatter: new URL('../../../assets/combat-vfx/veil/shatter.webp', import.meta.url).href,
        aura: new URL('../../../assets/combat-vfx/veil/aura.webp', import.meta.url).href,
    }),
});

export const COMBAT_VFX_COMMON = Object.freeze({
    poison: new URL('../../../assets/combat-vfx/common/poison.webp', import.meta.url).href,
    confused: new URL('../../../assets/combat-vfx/common/confused.webp', import.meta.url).href,
    lightning: new URL('../../../assets/combat-vfx/common/lightning.webp', import.meta.url).href,
});

// 初始方案的特效效果模型：包含配色、质感滤镜、顿帧倍率与动画节奏系数。
export const COMBAT_VFX_THEMES = Object.freeze({
    initial: Object.freeze({
        id: 'initial',
        pack: 'veil',
        label: '经典·霜夜映画',
        hitstopScale: 0.95,
        shakeScale: 0.95,
        palette: Object.freeze({
            hit: '#f2e0be', heavy: '#ffba66', ko: '#ff7054',
            guard: '#9ad6ff', break: '#84dcff',
            buff: '#8fe3b0', heal: '#6ce6a4',
            debuff: '#c280ff', poison: '#8be858', confused: '#d298ff', vulnerable: '#ff6b80',
            artifact: '#ffefc2', cleanse: '#b4f2ff',
        }),
        filters: Object.freeze({
            buff: 'saturate(1.1) brightness(1.06)',
            heal: 'hue-rotate(88deg) saturate(1.2) brightness(1.08)',
            block: 'hue-rotate(155deg) saturate(1.15) brightness(1.1)',
            debuff: 'hue-rotate(232deg) saturate(1.3) contrast(1.1)',
            vulnerable: 'hue-rotate(-30deg) saturate(1.45) contrast(1.12)',
            artifact: 'saturate(1.2) brightness(1.18)',
            cleanse: 'hue-rotate(138deg) saturate(1.1) brightness(1.2)',
        }),
    }),
});

export function resolveVfxTheme(skin) {
    const key = String(skin || '').trim();
    return COMBAT_VFX_THEMES[key] || COMBAT_VFX_THEMES.initial;
}

export function vfxTextureUrl(skin, slot) {
    if (COMBAT_VFX_COMMON[slot]) return COMBAT_VFX_COMMON[slot];
    const theme = resolveVfxTheme(skin);
    const pack = COMBAT_VFX_PACKS[theme.pack] || COMBAT_VFX_PACKS.veil;
    return pack[slot] || pack.burst;
}
