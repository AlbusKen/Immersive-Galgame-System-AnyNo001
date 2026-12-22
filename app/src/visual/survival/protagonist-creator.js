// 主角信息设定与实时多层立绘捏脸页面（0 SVG / v3 多脸型与女性身材胸型）：
// 点击开场白「开始求生」后进入；实时调用 spriteProvider.resolveAsync 缝合脸型/年纪/胸型素体 + 身高体型 + 服装 + 发型发色 + 配饰；
// 确认后提交 start (prologue: true, protagonist) 并直接跳转全屏 IGS 序章寻址流程。

import { BASE_TEMPLATE_META } from '../../survival/sprite/kits.js';
import { checkPartConstraints, rollRecipe, validateRecipeConstraints } from '../../survival/sprite/recipe.js';
import { buildProtagonistProfile } from '../../survival/protagonist-profile.js';
import { describeOccupationStarterPreview } from '../../survival/survival-starter-deck.js';
import { describeEffects } from '../igs-ui/combat-card-art.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';
import {
    getPbrPedestalUrl,
    getUiMetalTexUrl,
    getWelcomeHeroUrl,
    shelterCrestImg,
} from './camp-panel-icons.js';

export const PROTAGONIST_CREATOR_STYLE_ID = 'igs-survival-protagonist-creator-style';
export const PROTAGONIST_CREATOR_ROOT_ID = 'igs-survival-protagonist-creator';

const OCCUPATIONS = Object.freeze([
    {
        id: '退役工兵',
        label: '退役工兵',
        perk: '力量/体质 +3 · 起手废铁 +4',
        desc: '擅长筑墙抢修与机械拆解，面对突袭沉稳可靠。',
        defaultBio: '灰烬历前在工程抢修队服役，习惯先看水源与承重墙。',
        preset: { outfit: 'engineer', gear: 'goggles', hair: 'short' },
        femPreset: { outfit: 'tactical_vest', gear: 'goggles', hair: 'ponytail' },
    },
    {
        id: '战地医护',
        label: '战地医护',
        perk: '智力/感知 +3 · 起手药品 +2',
        desc: '熟悉创伤清创与药剂调配，能稳住伤员与营地士气。',
        defaultBio: '曾在灾区流动急救站值守，随身绷带与消毒酒精从不离手。',
        preset: { outfit: 'medic', gear: 'glasses', hair: 'ponytail' },
        femPreset: { outfit: 'medic', gear: 'glasses', hair: 'bob' },
    },
    {
        id: '荒原斥候',
        label: '荒原斥候',
        perk: '敏捷 +3 · 起手口粮 +4',
        desc: '惯走旧国道与废墟暗巷，擅长寻址侦察与避险搜刮。',
        defaultBio: '常年独行于旧国道与废弃站台之间，靠听风辨路活了下来。',
        preset: { outfit: 'scout', gear: 'headset', hair: 'messy' },
        femPreset: { outfit: 'fitted_jacket', gear: 'headset', hair: 'ponytail' },
    },
    {
        id: '拾荒木工',
        label: '拾荒木工',
        perk: '力量/感知 +2 · 起手木材 +6',
        desc: '眼里全是能拆的门框与梁木，起家建营效率最高。',
        defaultBio: '灾前是老城区的修缮木匠，一把撬棍就能把废墟拆出像样屋顶。',
        preset: { outfit: 'parka', gear: 'scarf', hair: 'short' },
        femPreset: { outfit: 'knit_sweater', gear: 'scarf', hair: 'long_wavy' },
    },
]);

const FEM_BASE_IDS = Object.freeze([
    'fem_petite_flat',
    'fem_young',
    'fem_curvy_round',
    'fem_mature_full',
    'fem_older',
]);

const MASC_BASE_IDS = Object.freeze([
    'youth_slim',
    'masc_young',
    'masc_broad',
    'masc_older',
]);

const HEIGHT_OPTIONS = Object.freeze([
    { id: 'short', label: '偏矮（~160cm）' },
    { id: 'average', label: '中等（~173cm）' },
    { id: 'tall', label: '高挑（~185cm）' },
]);

const BUILD_OPTIONS = Object.freeze([
    { id: 'slim', label: '偏瘦清癯' },
    { id: 'average', label: '匀称精干' },
    { id: 'stocky', label: '壮硕敦实' },
]);

const BUST_OPTIONS = Object.freeze([
    { id: 'flat', label: '纤细平胸' },
    { id: 'medium', label: '匀称适中' },
    { id: 'full', label: '丰满饱满' },
]);

const ABILITY_META = Object.freeze([
    { key: 'str', label: '力量' },
    { key: 'dex', label: '敏捷' },
    { key: 'con', label: '体质' },
    { key: 'int', label: '智力' },
    { key: 'wis', label: '感知' },
    { key: 'cha', label: '魅力' },
]);

function formatAbilityMod(score) {
    const mod = Math.floor(((Number(score) || 10) - 10) / 2);
    return mod >= 0 ? `+${mod}` : String(mod);
}

const METAL_TEX = getUiMetalTexUrl();
const PEDESTAL_BG = getPbrPedestalUrl();
const HERO_BG = getWelcomeHeroUrl();

const CREATOR_CSS = `
#${PROTAGONIST_CREATOR_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483070;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background:
    radial-gradient(ellipse 75% 65% at 50% 35%, rgba(12, 12, 11, 0.78), rgba(6, 6, 5, 0.96)),
    url("${HERO_BG}") center / cover no-repeat;
  backdrop-filter: blur(6px);
  box-sizing: border-box;
  font-family: ${IGS_UI_FONT_SANS};
  color: #eeeae0;
  text-shadow: none;
  -webkit-font-smoothing: antialiased;
}
#${PROTAGONIST_CREATOR_ROOT_ID}[data-open="1"] { display: flex; }
#${PROTAGONIST_CREATOR_ROOT_ID} * { box-sizing: border-box; }
#${PROTAGONIST_CREATOR_ROOT_ID} ::-webkit-scrollbar { width: 5px; height: 5px; }
#${PROTAGONIST_CREATOR_ROOT_ID} ::-webkit-scrollbar-track { background: rgba(9, 9, 8, 0.5); }
#${PROTAGONIST_CREATOR_ROOT_ID} ::-webkit-scrollbar-thumb { background: rgba(238, 234, 224, 0.22); }
#${PROTAGONIST_CREATOR_ROOT_ID} ::-webkit-scrollbar-thumb:hover { background: #c86336; }

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell {
  width: min(1220px, 100%);
  height: min(840px, calc(100dvh - 28px));
  max-height: calc(100dvh - 28px);
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(238, 234, 224, 0.3);
  border-radius: 0;
  background:
    linear-gradient(180deg, rgba(16, 15, 14, 0.92), rgba(10, 10, 9, 0.96)),
    url("${METAL_TEX}") repeat;
  background-blend-mode: overlay;
  background-size: auto, 260px 260px;
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.92);
  overflow: hidden;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid rgba(238, 234, 224, 0.16);
  background: #0a0a09;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-title-wrap { display: flex; align-items: center; gap: 12px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-crest { width: 32px; height: 32px; object-fit: contain; filter: drop-shadow(0 3px 8px rgba(0,0,0,0.8)); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-title {
  margin: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 19px;
  font-weight: 400;
  letter-spacing: 0.18em;
  color: #f5f1e8;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-step-tag {
  padding: 3px 11px;
  border-left: 2px solid #c86336;
  background: rgba(238, 234, 224, 0.06);
  color: #c8c2b6;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body {
  display: grid;
  grid-template-columns: 392px minmax(0, 1fr);
  gap: 0;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 左侧 UE5 3D 转台人物展厅（零圆角、全高震撼立绘比例） */
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-right: 1px solid rgba(238, 234, 224, 0.16);
  background: #0b0b0a;
  min-height: 0;
  overflow-y: auto;
  perspective: 900px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage {
  position: relative;
  width: 100%;
  flex: 1 1 auto;
  min-height: 240px;
  border: 1px solid rgba(238, 234, 224, 0.24);
  border-radius: 0;
  background:
    radial-gradient(ellipse 65% 32% at 50% 88%, rgba(200, 99, 54, 0.24), transparent 72%),
    linear-gradient(180deg, rgba(10, 10, 9, 0.14) 0%, rgba(10, 10, 9, 0.36) 100%),
    url("${PEDESTAL_BG}") center bottom / cover no-repeat;
  box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.6);
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform-style: preserve-3d;
  transition: transform 0.2s ease;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage img {
  width: 98%;
  height: 94%;
  object-fit: contain;
  object-position: center bottom;
  display: block;
  margin-bottom: 12px;
  filter: drop-shadow(0 16px 26px rgba(0, 0, 0, 0.82));
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  right: 10px;
  display: flex;
  justify-content: space-between;
  gap: 6px;
  pointer-events: none;
  z-index: 4;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-pill {
  padding: 2px 8px;
  border-radius: 0;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  background: rgba(10, 10, 9, 0.84);
  border: 1px solid rgba(238, 234, 224, 0.26);
  color: #c8c2b6;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-meta {
  padding: 10px 12px;
  border: 1px solid rgba(238, 234, 224, 0.16);
  border-left: 3px solid #c86336;
  background: rgba(18, 17, 15, 0.88);
  font-size: 11.5px;
  line-height: 1.55;
  color: #8e887d;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-meta strong {
  font-family: ${IGS_UI_FONT_SERIF};
  color: #f5f1e8;
  font-size: 16px;
  font-weight: 400;
  letter-spacing: 0.08em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-actions { display: flex; gap: 8px; }

/* 右侧建筑级配置工作台 */
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-form-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  overflow-y: auto;
  padding: 16px 20px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-section {
  padding: 13px 15px;
  border: 1px solid rgba(238, 234, 224, 0.16);
  border-radius: 0;
  background: rgba(18, 17, 15, 0.78);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-sec-title {
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: #f5f1e8;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(238, 234, 224, 0.14);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-group-box {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 11px;
  border-left: 2px solid rgba(238, 234, 224, 0.22);
  background: rgba(10, 10, 9, 0.52);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-sub-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: #8e887d;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-field-row { display: grid; grid-template-columns: 156px minmax(0, 1fr); gap: 10px; align-items: start; }
#${PROTAGONIST_CREATOR_ROOT_ID} textarea.igs-pc-input { min-height: 52px; height: auto; padding: 7px 10px; line-height: 1.45; resize: vertical; font-family: inherit; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-label { display: flex; flex-direction: column; gap: 5px; font-size: 11px; font-weight: 600; color: #8e887d; letter-spacing: 0.06em; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-input {
  height: 34px;
  padding: 0 10px;
  border: 1px solid rgba(238, 234, 224, 0.26);
  border-radius: 0;
  background: #090908;
  color: #eeeae0;
  font-size: 13px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-input:focus { outline: none; border-color: #eeeae0; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card {
  text-align: left;
  padding: 10px 12px;
  border: 1px solid rgba(238, 234, 224, 0.2);
  border-left: 2px solid rgba(238, 234, 224, 0.28);
  border-radius: 0;
  background: rgba(14, 13, 12, 0.85);
  color: #eeeae0;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: all 0.14s ease;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card:hover { border-color: rgba(238, 234, 224, 0.56); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card[data-active="1"] {
  border-color: #eeeae0;
  border-left: 3px solid #c86336;
  background: #eeeae0;
  color: #11110f;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-name { font-family: ${IGS_UI_FONT_SERIF}; font-size: 15px; font-weight: 400; letter-spacing: 0.08em; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-perk { font-size: 11px; color: #df8a57; font-weight: 600; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card[data-active="1"] .igs-pc-occ-perk { color: #8c3d1b; }

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-auto-profile {
  padding: 10px 12px;
  border: 1px solid rgba(238, 234, 224, 0.18);
  border-left: 3px solid #c86336;
  background: rgba(11, 11, 10, 0.78);
  display: flex;
  flex-direction: column;
  gap: 9px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #eeeae0;
  letter-spacing: 0.06em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-traits { display: inline-flex; flex-wrap: wrap; gap: 5px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-trait {
  padding: 1px 7px;
  border: 1px solid rgba(200, 99, 54, 0.48);
  background: rgba(200, 99, 54, 0.14);
  color: #f0be96;
  font-size: 10.5px;
  font-weight: 600;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-abilities {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px 10px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-stat {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-stat-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  font-size: 11px;
  color: #b4ada0;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-stat-val { font-family: "IGS Oswald", ${IGS_UI_FONT_SANS}; color: #eeeae0; font-weight: 600; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-stat-mod { font-family: "IGS Oswald", ${IGS_UI_FONT_SANS}; color: #df8a57; font-size: 10.5px; font-weight: 600; margin-left: 3px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-bar-track {
  height: 4px;
  background: rgba(238, 234, 224, 0.14);
  overflow: hidden;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #b8582e, #e5a56d);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-specs { display: flex; flex-wrap: wrap; gap: 6px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-spec-badge {
  padding: 3px 8px;
  border: 1px solid rgba(142, 184, 208, 0.34);
  border-left: 2px solid #8eb8d0;
  background: rgba(20, 27, 34, 0.72);
  color: #dbe8f2;
  font-size: 11px;
  font-weight: 600;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-skills { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 11px; color: #9c9589; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-skill {
  padding: 1px 7px;
  border: 1px solid rgba(238, 234, 224, 0.18);
  background: rgba(238, 234, 224, 0.05);
  color: #d8d2c6;
  font-size: 10.5px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-summary {
  font-size: 11.5px;
  line-height: 1.5;
  color: #b4ada0;
}

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-preview {
  padding: 9px 11px;
  border: 1px solid rgba(238, 234, 224, 0.14);
  background: rgba(10, 10, 9, 0.68);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; font-size: 12px; color: #eeeae0; font-weight: 600; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-meta { font-size: 11.5px; color: #b4ada0; line-height: 1.5; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-cards { display: flex; flex-wrap: wrap; gap: 5px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card {
  padding: 2px 8px;
  border: 1px solid rgba(238, 234, 224, 0.22);
  border-radius: 0;
  background: #141311;
  color: #eeeae0;
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="attack"] { border-left: 2px solid #d86657; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="skill"] { border-left: 2px solid #8eb8d0; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="power"] { border-left: 2px solid #d49a4a; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-cost { font-family: "IGS Oswald", ${IGS_UI_FONT_SANS}; color: #df8a57; font-weight: 600; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-qty { color: #8e887d; font-size: 10.5px; }

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chips { display: flex; flex-wrap: wrap; gap: 5px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid rgba(238, 234, 224, 0.2);
  border-radius: 0;
  background: rgba(16, 15, 14, 0.85);
  color: #c8c2b6;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.12s ease;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip:hover:not(:disabled) { border-color: rgba(238, 234, 224, 0.6); color: #eeeae0; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip[data-active="1"] {
  border-color: #eeeae0;
  background: #eeeae0;
  color: #11110f;
  font-weight: 700;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip:disabled { opacity: 0.3; cursor: not-allowed; text-decoration: line-through; }

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatches { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-top: 2px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch {
  width: 22px;
  height: 22px;
  border-radius: 0;
  border: 1.5px solid #090908;
  box-shadow: 0 0 0 1px rgba(238, 234, 224, 0.26);
  cursor: pointer;
  transition: transform 0.12s ease;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch:hover { transform: scale(1.12); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch[data-active="1"] { border-color: #eeeae0; box-shadow: 0 0 0 2px #c86336; transform: scale(1.1); }

#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn {
  height: 36px;
  padding: 0 16px;
  border: 1px solid rgba(238, 234, 224, 0.32);
  border-radius: 0;
  background: rgba(238, 234, 224, 0.05);
  color: #eeeae0;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn:hover:not(:disabled) { border-color: #eeeae0; background: rgba(238, 234, 224, 0.14); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn[data-primary="1"] {
  border-color: #eeeae0;
  border-left: 4px solid #c86336;
  background: #eeeae0;
  color: #11110f;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 0.18em;
  padding: 0 26px;
  clip-path: polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 0 100%);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn[data-primary="1"]:hover:not(:disabled) { background: #ffffff; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn:disabled { opacity: 0.4; cursor: not-allowed; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid rgba(238, 234, 224, 0.16);
  background: #0a0a09;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-status { font-size: 12px; color: #df8a57; font-weight: 600; }
@media (max-width: 860px) {
  #${PROTAGONIST_CREATOR_ROOT_ID} { padding: 0; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell { width: 100%; height: 100dvh; max-height: 100dvh; border: 0; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body { grid-template-columns: 1fr; overflow-y: auto; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col { border-right: 0; border-bottom: 1px solid rgba(238, 234, 224, 0.16); }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage { min-height: 280px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-field-row,
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-grid { grid-template-columns: 1fr; }
}
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function createProtagonistCreatorPanel({
    global = globalThis.window || globalThis,
    spriteProvider = null,
    spriteKits = null,
    onConfirmStart = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let submitting = false;
    let previewUrl = '';
    let previewSource = '';
    let previewWounds = false;
    let importPanelOpen = false;
    let importUrlDraft = '';
    let importStatus = '';
    let rollSeq = 0;

    const defaultKitId = spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || 'wasteland-v2';
    let form = {
        scenario: 'open_wasteland',
        difficulty: 'standard',
        name: '林野',
        occupation: '退役工兵',
        bio: '灰烬历前在工程抢修队服役，习惯先看水源与承重墙。',
        kitId: defaultKitId,
        recipe: {
            kitId: defaultKitId,
            kitVersion: defaultKitId === 'wasteland-v2' ? '1.1.0' : '4.0.0',
            seed: 'protagonist-init',
            picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy', gear: 'goggles' },
            palette: { hair: '#231f20' },
            body: { height: 'average', build: 'average' },
        },
    };
    let statusMessage = '';
    let bioManuallyEdited = false;

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function syncRootInertState(el, openState) {
        if (!el) return;
        if (openState) {
            el.setAttribute('data-open', '1');
            el.inert = false;
            el.removeAttribute('inert');
            el.removeAttribute('aria-hidden');
        } else {
            el.setAttribute('data-open', '0');
            el.inert = true;
            el.setAttribute('inert', '');
            el.setAttribute('aria-hidden', 'true');
        }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(PROTAGONIST_CREATOR_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = PROTAGONIST_CREATOR_STYLE_ID;
            st.textContent = CREATOR_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = PROTAGONIST_CREATOR_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', '主角信息设定与立绘捏脸');
            syncRootInertState(root, false);
            root.addEventListener('click', handleClick);
            root.addEventListener('input', handleInput);
            root.addEventListener('change', handleChange);
            root.addEventListener('pointermove', handlePointerMove, { passive: true });
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function getKit() {
        return spriteProvider?.getKit?.(form.kitId) || null;
    }

    function isPartAllowedInCreator(kit, picks, layerId, part) {
        if (!kit || !part) return true;
        if (layerId === 'base') return true;
        const layerMap = new Map((kit.layers || []).map((l) => [l.id, l]));
        const others = { ...(picks || {}) };
        delete others[layerId];
        return checkPartConstraints(layerId, part, others, layerMap).ok;
    }

    function sanitizeCreatorPicks(kit, picks) {
        if (!kit || !picks) return picks;
        const next = { ...picks };
        const layerMap = new Map((kit.layers || []).map((l) => [l.id, l]));
        const baseMeta = getCurrentBaseMeta();
        for (const layer of kit.layers || []) {
            if (layer.id === 'base' || layer.hiddenInUi) continue;
            const pid = next[layer.id];
            if (!pid) continue;
            const part = layer.parts?.find((p) => p.id === pid);
            const others = { ...next };
            delete others[layer.id];
            if (!part || !checkPartConstraints(layer.id, part, others, layerMap).ok) {
                const rec = layer.id === 'outfit' ? baseMeta.recommendedOutfits : (layer.id === 'hair' ? baseMeta.recommendedHairs : []);
                const fallbackRec = (rec || [])
                    .map((id) => layer.parts?.find((p) => p.id === id))
                    .find((p) => p && checkPartConstraints(layer.id, p, others, layerMap).ok);
                const fallbackAny = fallbackRec || layer.parts?.find((p) => checkPartConstraints(layer.id, p, others, layerMap).ok);
                if (fallbackAny && (layer.required || layer.id === 'outfit')) {
                    next[layer.id] = fallbackAny.id;
                } else {
                    delete next[layer.id];
                }
            }
        }
        return next;
    }

    function isChildBase(kit, basePartId) {
        const basePart = kit?.layers?.find((l) => l.id === 'base')?.parts?.find((p) => p.id === basePartId);
        return Boolean(basePart && Array.isArray(basePart.tags) && basePart.tags.includes('child'));
    }

    function resolveBaseMetaForPart(part) {
        if (!part) return BASE_TEMPLATE_META.masc_young;
        const pm = part.meta && typeof part.meta === 'object' ? part.meta : null;
        const builtin = BASE_TEMPLATE_META[part.id] || null;
        return {
            id: part.id,
            gender: pm?.gender || builtin?.gender || ((part.tags || []).includes('fem') ? 'fem' : 'masc'),
            shortLabel: pm?.shortLabel || builtin?.shortLabel || part.label || part.id,
            ageGroup: pm?.ageGroup || builtin?.ageGroup || part.label || '青年',
            faceShape: pm?.faceShape || builtin?.faceShape || '标准脸型',
            defaultHeight: pm?.defaultHeight || builtin?.defaultHeight || 'average',
            defaultBuild: pm?.defaultBuild || builtin?.defaultBuild || 'average',
            defaultBust: pm?.defaultBust || builtin?.defaultBust || ((pm?.gender || builtin?.gender) === 'fem' ? 'medium' : ''),
            recommendedHairs: pm?.recommended?.hair || builtin?.recommendedHairs || [],
            recommendedOutfits: pm?.recommended?.outfit || builtin?.recommendedOutfits || [],
        };
    }

    function getCurrentBaseMeta() {
        const kit = getKit();
        const baseLayer = kit?.layers?.find((l) => l.id === 'base');
        const part = baseLayer?.parts?.find((p) => p.id === form.recipe.picks.base) || baseLayer?.parts?.[0] || null;
        return resolveBaseMetaForPart(part);
    }

    let previewRequestSeq = 0;

    async function refreshPreview() {
        const kit = getKit();
        if (!spriteProvider || !kit) return;
        const reqToken = ++previewRequestSeq;
        const res = await spriteProvider.resolveAsync(form.name || '主角', '平和', {
            kitId: kit.kitId,
            recipe: form.recipe,
            wounds: previewWounds ? ['minor'] : [],
            ignoreManual: true,
        });
        if (reqToken !== previewRequestSeq) return;
        previewUrl = res?.url || kit.silhouetteUrl || '';
        previewSource = res?.source || '';
        const img = root?.querySelector('[data-pc-preview-img]');
        if (img && previewUrl) img.src = previewUrl;
    }

    function buildAppearanceSummary() {
        const kit = getKit();
        const baseMeta = getCurrentBaseMeta();
        const hLabel = HEIGHT_OPTIONS.find((h) => h.id === form.recipe.body?.height)?.label?.split('（')[0] || '中等';
        const bLabel = BUILD_OPTIONS.find((b) => b.id === form.recipe.body?.build)?.label || '匀称';
        const bustId = form.recipe.body?.bust || baseMeta.defaultBust;
        const rawBustLabel = baseMeta.gender === 'fem'
            ? (BUST_OPTIONS.find((b) => b.id === bustId)?.label || '')
            : '';
        // 避免「匀称精干，匀称适中」重复措辞：中等胸型与匀称体型同时出现时省略默认胸型词
        const bustLabel = (bustId === 'medium' && bLabel.includes('匀称')) ? '' : rawBustLabel;
        const outfitPart = kit?.layers?.find((l) => l.id === 'outfit')?.parts?.find((p) => p.id === form.recipe.picks.outfit);
        const hairPart = kit?.layers?.find((l) => l.id === 'hair')?.parts?.find((p) => p.id === form.recipe.picks.hair);
        const gearPart = kit?.layers?.find((l) => l.id === 'gear')?.parts?.find((p) => p.id === form.recipe.picks.gear);
        return [
            baseMeta.ageGroup,
            baseMeta.faceShape,
            `身高${hLabel}`,
            bLabel,
            bustLabel,
            hairPart?.label || '',
            outfitPart?.label ? `身穿${outfitPart.label}` : '身穿贴身背心',
            gearPart?.label ? `佩戴${gearPart.label}` : '',
        ].filter(Boolean).join('，');
    }

    function render() {
        const el = ensureMounted();
        if (!el) return;
        const kit = getKit();
        const baseLayer = kit?.layers?.find((l) => l.id === 'base');
        const outfitLayer = kit?.layers?.find((l) => l.id === 'outfit');
        const hairLayer = kit?.layers?.find((l) => l.id === 'hair');
        const gearLayer = kit?.layers?.find((l) => l.id === 'gear');
        const extraLayers = (kit?.layers || []).filter((l) => !l.hiddenInUi && !['base', 'outfit', 'hair', 'gear'].includes(l.id));
        const hairColors = kit?.palettes?.hair || [];
        const outfitColors = kit?.palettes?.outfit || [];

        const allBaseParts = (baseLayer?.parts || []).map((p) => resolveBaseMetaForPart(p));
        const femBases = allBaseParts.filter((m) => m.gender === 'fem');
        const mascBases = allBaseParts.filter((m) => m.gender !== 'fem');
        const availableKits = spriteKits?.list?.() || (spriteProvider?.listKits?.() || []).map((k) => ({
            kitId: k.kitId,
            name: k.name,
            artStyle: k.style?.artStyle || '',
            mode: k.mode,
        }));

        const scenNames = { open_wasteland: '开放式废土序章', shelter: '旧砖窑营火', caravan: '翻覆商队残部', ruin_outpost: '旧哨站废墟' };
        const diffNames = { relaxed: '休整模式', standard: '标准求生', hard: '焦土硬核' };
        const baseMeta = getCurrentBaseMeta();
        const isFem = baseMeta.gender === 'fem';
        const isChild = isChildBase(kit, form.recipe.picks.base);
        const curBust = form.recipe.body?.bust || baseMeta.defaultBust || 'medium';
        const layersCount = Object.values(form.recipe.picks || {}).filter(Boolean).length + (previewWounds ? 1 : 0);
        const autoProfile = buildProtagonistProfile({
            name: form.name,
            occupation: form.occupation,
            bio: form.bio,
        });
        const starterDeckPreview = describeOccupationStarterPreview(form.occupation);
        const heroSkillSummary = describeEffects(starterDeckPreview.heroSkillEffects || []);

        el.innerHTML = `
          <div class="igs-pc-shell">
            <div class="igs-pc-head">
              <div class="igs-pc-title-wrap">
                ${shelterCrestImg(32, 'igs-pc-crest')}
                <h2 class="igs-pc-title">主角档案</h2>
              </div>
              <span class="igs-pc-step-tag">${escapeHtml(scenNames[form.scenario] || form.scenario)} · ${escapeHtml(diffNames[form.difficulty] || form.difficulty)}</span>
            </div>
            <div class="igs-pc-body">
              <div class="igs-pc-preview-col">
                <div class="igs-pc-stage">
                  <div class="igs-pc-stage-badge" style="justify-content:flex-end;">
                    <span class="igs-pc-pill">${escapeHtml(baseMeta.faceShape)}</span>
                  </div>
                  <img data-pc-preview-img src="${escapeHtml(previewUrl)}" alt="主角立绘" />
                </div>
                <div class="igs-pc-preview-meta">
                  <div><strong data-pc-preview-name>${escapeHtml(form.name || '未命名')}</strong> · ${escapeHtml(form.occupation)}</div>
                  <div>${escapeHtml(buildAppearanceSummary())}</div>
                </div>
                <div class="igs-pc-preview-actions">
                  <button type="button" class="igs-pc-btn" style="flex:1;" data-pc-action="reroll">随机外观</button>
                  <button type="button" class="igs-pc-btn" data-pc-action="toggle-wound" title="仅预览受伤时的立绘绷带效果，开局默认无伤">${previewWounds ? '隐藏战伤预览' : '预览战伤'}</button>
                </div>
              </div>

              <div class="igs-pc-form-col">
                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title"><span>档案与出身</span></div>
                  <div class="igs-pc-field-row">
                    <label class="igs-pc-label">
                      姓名
                      <input type="text" class="igs-pc-input" data-pc-input="name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="代号或姓名" />
                    </label>
                    <label class="igs-pc-label">
                      简述
                      <textarea class="igs-pc-input" data-pc-input="bio" rows="2" maxlength="120" placeholder="背景或性格">${escapeHtml(form.bio)}</textarea>
                    </label>
                  </div>
                  <div class="igs-pc-occ-grid">
                    ${OCCUPATIONS.map((occ) => `
                      <button type="button" class="igs-pc-occ-card" data-pc-action="pick-occ" data-occ="${escapeHtml(occ.id)}" data-active="${form.occupation === occ.id ? '1' : '0'}" title="${escapeHtml(occ.desc)}">
                        <span class="igs-pc-occ-name">${escapeHtml(occ.label)}</span>
                        <span class="igs-pc-occ-perk">${escapeHtml(occ.perk)}</span>
                      </button>
                    `).join('')}
                  </div>
                  <div class="igs-pc-auto-profile" data-protagonist-auto-profile="1" data-occ="${escapeHtml(autoProfile.occupation)}">
                    <div class="igs-pc-ap-head">
                      <span>职业档案 · ${escapeHtml(autoProfile.occupation)}</span>
                      <span class="igs-pc-ap-traits">
                        ${(autoProfile.traits || []).map((t) => `<span class="igs-pc-ap-trait" data-pc-trait="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('')}
                      </span>
                    </div>
                    <div class="igs-pc-ap-abilities">
                      ${ABILITY_META.map((ab) => {
                        const score = Number(autoProfile.abilities?.[ab.key]) || 10;
                        const mod = formatAbilityMod(score);
                        const pct = Math.max(20, Math.min(100, Math.round((score / 18) * 100)));
                        return `
                          <div class="igs-pc-ap-stat" data-ability="${ab.key}">
                            <div class="igs-pc-ap-stat-top">
                              <span>${escapeHtml(ab.label)}</span>
                              <span><span class="igs-pc-ap-stat-val">${score}</span><span class="igs-pc-ap-stat-mod">(${escapeHtml(mod)})</span></span>
                            </div>
                            <div class="igs-pc-ap-bar-track"><div class="igs-pc-ap-bar-fill" style="width:${pct}%"></div></div>
                          </div>
                        `;
                      }).join('')}
                    </div>
                    <div class="igs-pc-ap-specs">
                      ${(autoProfile.specialties || []).map((sp) => `
                        <span class="igs-pc-ap-spec-badge" data-specialty-id="${escapeHtml(sp.id)}" title="${escapeHtml(sp.desc || '')}">${escapeHtml(sp.name)}${sp.bonusLabel ? ` · ${escapeHtml(sp.bonusLabel)}` : ''}</span>
                      `).join('')}
                    </div>
                    <div class="igs-pc-ap-skills">
                      <span>自带技能：</span>
                      ${(autoProfile.skills || []).map((sk) => `<span class="igs-pc-ap-skill">${escapeHtml(sk)}</span>`).join('')}
                    </div>
                  </div>
                  <div class="igs-pc-deck-preview" data-pc-starter-deck>
                    <div class="igs-pc-deck-head">
                      <span>初始卡组 · ${escapeHtml(starterDeckPreview.archetypeLabel)} (${starterDeckPreview.deckSize})</span>
                      <span>基础生命 ${starterDeckPreview.hp}</span>
                    </div>
                    <div class="igs-pc-deck-meta">
                      被动：<strong>${escapeHtml(starterDeckPreview.classPassiveName)}</strong> ｜ 技能：<strong>${escapeHtml(starterDeckPreview.heroSkillName)}</strong>${heroSkillSummary ? `（${escapeHtml(heroSkillSummary)}）` : ''}
                    </div>
                    <div class="igs-pc-deck-cards">
                      ${starterDeckPreview.cards.map((c) => `
                        <span class="igs-pc-deck-card" data-type="${escapeHtml(c.type)}" title="${escapeHtml(describeEffects(c.effects || []))}">
                          <span class="igs-pc-deck-cost">${escapeHtml(c.cost)}费</span>
                          <span>${escapeHtml(c.name)}</span>
                          <span class="igs-pc-deck-qty">×${c.copies}</span>
                        </span>
                      `).join('')}
                    </div>
                  </div>
                </div>

                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title">
                    <span>素体与身材</span>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      ${availableKits.length > 0 ? `
                        <select class="igs-pc-input" style="height:26px;font-size:11.5px;padding:0 8px;" data-pc-select="kitId" title="立绘画风">
                          ${availableKits.map((k) => {
                              const prettyKitName = ({
                                  'wasteland-v2': '废土写实厚涂',
                                  'wasteland-v1': '废土硬朗手绘',
                                  'wasteland-v3': '废土精致插画',
                                  'piclib1-single': '经典立绘绘卷',
                              })[k.kitId] || String(k.name || '自定义绘卷').replace(/\s*(v\d+|缝合套件|单层过渡套件|图片库\d*|\([^)]*\))/gi, '').trim() || '自定义绘卷';
                              return `<option value="${escapeHtml(k.kitId)}" ${k.kitId === form.kitId ? 'selected' : ''}>${escapeHtml(prettyKitName)}</option>`;
                          }).join('')}
                        </select>
                      ` : ''}
                      ${spriteKits ? `<button type="button" class="igs-pc-chip" style="height:26px;font-size:11px;" data-pc-action="toggle-import-kit">${importPanelOpen ? '收起' : '+ 外部套件'}</button>` : ''}
                      <button type="button" class="igs-pc-chip" style="height:26px;font-size:11px;" data-pc-action="apply-face-pairing">推荐搭配</button>
                    </div>
                  </div>
                  ${importPanelOpen ? `
                    <div class="igs-pc-group-box">
                      <div style="display:flex;gap:6px;">
                        <input type="text" class="igs-pc-input" style="flex:1;height:30px;font-size:12px;" data-pc-input="importUrl" value="${escapeHtml(importUrlDraft)}" placeholder="sprite-kit.json URL" />
                        <button type="button" class="igs-pc-btn" style="height:30px;font-size:12px;padding:0 12px;" data-primary="1" data-pc-action="import-kit-url">载入</button>
                      </div>
                      ${importStatus ? `<div style="font-size:11.5px;color:#fde68a;">${escapeHtml(importStatus)}</div>` : ''}
                    </div>
                  ` : ''}
                  ${femBases.length ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">女性素体</div>
                      <div class="igs-pc-chips">
                        ${femBases.map((m) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="base" data-part="${escapeHtml(m.id)}" data-active="${form.recipe.picks.base === m.id ? '1' : '0'}">${escapeHtml(m.shortLabel)}</button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${mascBases.length ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">男性素体</div>
                      <div class="igs-pc-chips">
                        ${mascBases.map((m) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="base" data-part="${escapeHtml(m.id)}" data-active="${form.recipe.picks.base === m.id ? '1' : '0'}">${escapeHtml(m.shortLabel)}</button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  <div class="igs-pc-group-box">
                    <div class="igs-pc-sub-label">体格参数</div>
                    <div style="display:flex;flex-wrap:wrap;gap:8px;">
                      <div class="igs-pc-chips">
                        ${HEIGHT_OPTIONS.map((h) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-height" data-height="${h.id}" data-active="${(form.recipe.body?.height || 'average') === h.id ? '1' : '0'}">身高 · ${h.label.split('（')[0]}</button>
                        `).join('')}
                      </div>
                      <div class="igs-pc-chips">
                        ${BUILD_OPTIONS.map((b) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-build" data-build="${b.id}" data-active="${(form.recipe.body?.build || 'average') === b.id ? '1' : '0'}">${b.label}</button>
                        `).join('')}
                      </div>
                      ${isFem && !isChild ? `
                        <div class="igs-pc-chips">
                          ${BUST_OPTIONS.map((b) => `
                            <button type="button" class="igs-pc-chip" data-pc-action="pick-bust" data-bust="${b.id}" data-active="${curBust === b.id ? '1' : '0'}">${b.label}</button>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>
                  </div>
                </div>

                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title"><span>发型、服装与配饰</span></div>
                  ${hairLayer ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">发型 & 发色</div>
                      <div class="igs-pc-chips">
                        ${hairLayer.parts.map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="hair" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.hair === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                      <div class="igs-pc-swatches">
                        ${hairColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="hair" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.hair === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${outfitLayer ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">服装 & 服色</div>
                      <div class="igs-pc-chips">
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="" data-active="${!form.recipe.picks.outfit ? '1' : '0'}">贴身背心</button>
                        ${outfitLayer.parts.map((p) => {
                          const allowed = isPartAllowedInCreator(kit, form.recipe.picks, 'outfit', p);
                          return `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.outfit === p.id ? '1' : '0'}" ${allowed ? '' : 'disabled title="当前素体不可选用"'}>${escapeHtml(p.label)}</button>`;
                        }).join('')}
                      </div>
                      <div class="igs-pc-swatches">
                        <button type="button" class="igs-pc-chip" style="height:22px;padding:0 8px;font-size:11px;" data-pc-action="pick-color" data-layer="outfit" data-color="" data-active="${!form.recipe.palette?.outfit ? '1' : '0'}">原色</button>
                        ${outfitColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="outfit" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.outfit === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${gearLayer ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">配饰</div>
                      <div class="igs-pc-chips">
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="gear" data-part="" data-active="${!form.recipe.picks.gear ? '1' : '0'}">无配饰</button>
                        ${gearLayer.parts.map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="gear" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.gear === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${extraLayers.map((layer) => `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">${escapeHtml(layer.label)}</div>
                      <div class="igs-pc-chips">
                        ${layer.required ? '' : `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="${escapeHtml(layer.id)}" data-part="" data-active="${!form.recipe.picks[layer.id] ? '1' : '0'}">无</button>`}
                        ${layer.parts.map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="${escapeHtml(layer.id)}" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks[layer.id] === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>
            <div class="igs-pc-foot">
              <span class="igs-pc-status" data-pc-status>${escapeHtml(statusMessage)}</span>
              <div style="display:flex;gap:10px;">
                <button type="button" class="igs-pc-btn" data-pc-action="close" ${submitting ? 'disabled' : ''}>返回</button>
                <button type="button" class="igs-pc-btn" data-primary="1" data-pc-action="confirm" ${submitting ? 'disabled' : ''}>${submitting ? '启程中…' : '确认进入'}</button>
              </div>
            </div>
          </div>
        `;
    }

    function handlePointerMove(ev) {
        const stage = root?.querySelector?.('.igs-pc-stage');
        if (!stage) return;
        const r = stage.getBoundingClientRect?.();
        if (!r || !r.width || !r.height) return;
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
            stage.style.transform = '';
            return;
        }
        const nx = ((ev.clientX - r.left) / r.width) - 0.5;
        const ny = ((ev.clientY - r.top) / r.height) - 0.5;
        stage.style.transform = `rotateX(${(-ny * 5.5).toFixed(2)}deg) rotateY(${(nx * 6.5).toFixed(2)}deg)`;
    }

    function handleInput(ev) {
        const input = ev.target?.closest?.('[data-pc-input]');
        if (!input) return;
        const field = input.getAttribute('data-pc-input');
        if (field === 'name') {
            form.name = String(input.value || '').slice(0, 24);
            const nameEl = root?.querySelector?.('[data-pc-preview-name]');
            if (nameEl) nameEl.textContent = form.name || '未命名';
        }
        if (field === 'bio') {
            form.bio = String(input.value || '').slice(0, 120);
            const trimmed = form.bio.trim();
            bioManuallyEdited = Boolean(trimmed) && !OCCUPATIONS.some((o) => o.defaultBio === trimmed || o.desc === trimmed);
        }
        if (field === 'importUrl') importUrlDraft = String(input.value || '').trim();
    }

    async function switchActiveKit(nextKitId) {
        const kit = spriteProvider?.getKit?.(nextKitId);
        if (!kit || kit.kitId !== nextKitId) return;
        form.kitId = kit.kitId;
        spriteKits?.setActiveKit?.(kit.kitId, { persist: true });
        const rolled = rollRecipe(kit, { seed: `pc-kit-${kit.kitId}-${Date.now()}` });
        if (rolled.ok && rolled.recipe) {
            form.recipe = rolled.recipe;
        }
        render();
        await refreshPreview();
    }

    async function handleChange(ev) {
        const sel = ev.target?.closest?.('[data-pc-select="kitId"]');
        if (!sel || submitting) return;
        await switchActiveKit(String(sel.value || '').trim());
    }

    async function handleClick(ev) {
        const btn = ev.target?.closest?.('[data-pc-action]');
        if (!btn || submitting) return;
        const action = btn.getAttribute('data-pc-action');

        if (action === 'close') {
            close();
            return;
        }
        if (action === 'toggle-import-kit') {
            importPanelOpen = !importPanelOpen;
            importStatus = '';
            render();
            return;
        }
        if (action === 'import-kit-url' && spriteKits) {
            if (!importUrlDraft) {
                importStatus = '请先粘贴外部 sprite-kit.json 链接。';
                render();
                return;
            }
            importStatus = '正在拉取并校验外部立绘套件…';
            render();
            const res = await spriteKits.loadFromUrl(importUrlDraft, { setActive: true, persist: true });
            if (res.ok && res.kit) {
                importStatus = `已成功加载并切换至「${res.kit.name}」（v${res.kit.kitVersion}）`;
                importPanelOpen = false;
                await switchActiveKit(res.kit.kitId);
            } else {
                importStatus = res.message || `加载失败：${res.reason || '校验未通过'}`;
                render();
            }
            return;
        }
        if (action === 'toggle-wound') {
            previewWounds = !previewWounds;
            render();
            await refreshPreview();
            return;
        }
        if (action === 'apply-face-pairing') {
            const kit = getKit();
            const meta = getCurrentBaseMeta();
            form.recipe.picks = sanitizeCreatorPicks(kit, {
                ...form.recipe.picks,
                hair: meta.recommendedHairs?.[0] || form.recipe.picks.hair || 'short',
                outfit: meta.recommendedOutfits?.[0] || form.recipe.picks.outfit || 'scout',
            });
            form.recipe.body = {
                height: meta.defaultHeight,
                build: meta.defaultBuild,
                ...(meta.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
            };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'reroll') {
            const kit = getKit();
            if (kit) {
                rollSeq += 1;
                const res = rollRecipe(kit, { seed: `pc-roll-${Date.now()}-${rollSeq}` });
                if (res.ok && res.recipe) {
                    form.recipe = res.recipe;
                    render();
                    await refreshPreview();
                }
            }
            return;
        }
        if (action === 'pick-occ') {
            const kit = getKit();
            const occId = btn.getAttribute('data-occ');
            const occ = OCCUPATIONS.find((o) => o.id === occId);
            if (occ) {
                form.occupation = occ.id;
                if (!bioManuallyEdited) {
                    form.bio = occ.defaultBio || occ.desc || form.bio;
                }
                const isFem = getCurrentBaseMeta().gender === 'fem';
                form.recipe.picks = sanitizeCreatorPicks(kit, { ...form.recipe.picks, ...(isFem && occ.femPreset ? occ.femPreset : occ.preset) });
                render();
                await refreshPreview();
            }
            return;
        }
        if (action === 'pick-part') {
            const kit = getKit();
            const layer = btn.getAttribute('data-layer');
            const part = btn.getAttribute('data-part') || '';
            if (!layer) return;
            if (part && layer !== 'base' && kit) {
                const layerObj = kit.layers?.find((l) => l.id === layer);
                const partObj = layerObj?.parts?.find((p) => p.id === part);
                if (partObj && !isPartAllowedInCreator(kit, form.recipe.picks, layer, partObj)) {
                    statusMessage = '当前素体不可选用该部件。';
                    render();
                    return;
                }
            }
            const prevGender = layer === 'base' ? getCurrentBaseMeta().gender : '';
            if (!part) delete form.recipe.picks[layer];
            else form.recipe.picks[layer] = part;
            if (layer === 'base') {
                const partObj = kit?.layers?.find((l) => l.id === 'base')?.parts?.find((p) => p.id === part);
                const meta = partObj ? resolveBaseMetaForPart(partObj) : BASE_TEMPLATE_META[part];
                if (meta) {
                    form.recipe.body = {
                        height: meta.defaultHeight,
                        build: meta.defaultBuild,
                        ...(meta.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
                    };
                    if (meta.gender !== prevGender) {
                        if (meta.recommendedHairs?.[0]) form.recipe.picks.hair = meta.recommendedHairs[0];
                        if (meta.recommendedOutfits?.[0] && form.recipe.picks.outfit) {
                            form.recipe.picks.outfit = meta.recommendedOutfits[0];
                        }
                    }
                    if (part === 'masc_older') form.recipe.palette = { ...(form.recipe.palette || {}), hair: '#7f8389' };
                }
                form.recipe.picks = sanitizeCreatorPicks(kit, form.recipe.picks);
            }
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-height') {
            const h = btn.getAttribute('data-height') || 'average';
            form.recipe.body = { ...(form.recipe.body || { build: 'average' }), height: h };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-build') {
            const b = btn.getAttribute('data-build') || 'average';
            form.recipe.body = { ...(form.recipe.body || { height: 'average' }), build: b };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-bust') {
            const bust = btn.getAttribute('data-bust') || 'medium';
            form.recipe.body = { ...(form.recipe.body || { height: 'average', build: 'average' }), bust };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-color') {
            const layer = btn.getAttribute('data-layer');
            const color = btn.getAttribute('data-color') || '';
            if (!layer) return;
            const nextPalette = { ...(form.recipe.palette || {}) };
            if (color) nextPalette[layer] = color;
            else delete nextPalette[layer];
            form.recipe.palette = nextPalette;
            render();
            await refreshPreview();
            return;
        }
        if (action === 'confirm') {
            const cleanName = String(form.name || '').trim() || '林野';
            const baseMeta = getCurrentBaseMeta();
            const occMeta = OCCUPATIONS.find((o) => o.id === form.occupation) || OCCUPATIONS[0];
            submitting = true;
            statusMessage = '启程准备中…';
            render();
            try {
                let portraitUrl = previewUrl;
                if (spriteProvider && typeof spriteProvider.resolveAsync === 'function') {
                    const composed = await spriteProvider.resolveAsync(cleanName, '平和', {
                        kitId: form.recipe.kitId,
                        recipe: form.recipe,
                        ignoreManual: true,
                    });
                    if (composed?.url) portraitUrl = composed.url;
                }
                const autoProfile = buildProtagonistProfile({
                    name: cleanName,
                    occupation: occMeta.id,
                    trait: occMeta.perk,
                    bio: String(form.bio || '').trim(),
                    appearance: buildAppearanceSummary(),
                    recipe: structuredClone(form.recipe),
                });
                const payload = {
                    scenario: form.scenario || 'open_wasteland',
                    difficulty: form.difficulty,
                    portraitUrl,
                    protagonist: {
                        name: cleanName,
                        gender: baseMeta.gender === 'fem' ? '女' : '男',
                        ageGroup: baseMeta.ageGroup,
                        faceShape: baseMeta.faceShape,
                        height: form.recipe.body?.height || 'average',
                        build: form.recipe.body?.build || 'average',
                        ...(baseMeta.gender === 'fem' ? { bust: form.recipe.body?.bust || baseMeta.defaultBust || 'medium' } : {}),
                        occupation: occMeta.id,
                        trait: occMeta.perk,
                        bio: String(form.bio || '').trim(),
                        appearance: buildAppearanceSummary(),
                        recipe: structuredClone(form.recipe),
                        abilities: { ...autoProfile.abilities },
                        specialties: structuredClone(autoProfile.specialties),
                        skills: [...autoProfile.skills],
                        traits: [...autoProfile.traits],
                        profileSummary: autoProfile.profileSummary,
                        starterResources: { ...(autoProfile.starterResources || {}) },
                        autoProfiled: true,
                    },
                };
                submitting = false;
                close();
                if (typeof onConfirmStart === 'function') {
                    void Promise.resolve(onConfirmStart(payload)).catch(() => {});
                }
            } catch (err) {
                statusMessage = `立绘建立异常：${String(err?.message || err)}`;
                submitting = false;
                render();
            }
        }
    }

    async function open({ scenario = 'open_wasteland', difficulty = 'standard' } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        form.scenario = String(scenario || 'open_wasteland');
        form.difficulty = String(difficulty || 'standard');
        const activeId = spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || form.kitId;
        if (activeId && activeId !== form.kitId) {
            const nextKit = spriteProvider?.getKit?.(activeId);
            if (nextKit) {
                form.kitId = nextKit.kitId;
                const rolled = rollRecipe(nextKit, { seed: `pc-init-${nextKit.kitId}` });
                if (rolled.ok && rolled.recipe) form.recipe = rolled.recipe;
            }
        }
        submitting = false;
        statusMessage = '';
        bioManuallyEdited = false;
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'dom-unavailable' };
        isOpen = true;
        syncRootInertState(el, true);
        render();
        await refreshPreview();
        return { ok: true };
    }

    function close() {
        isOpen = false;
        if (root) syncRootInertState(root, false);
        return { ok: true };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('input', handleInput);
            root.removeEventListener('change', handleChange);
            root.removeEventListener('pointermove', handlePointerMove);
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        getState: () => ({ open: isOpen, submitting, form: structuredClone(form), previewSource }),
        destroy,
    };
}
