// 主角档案：实时多层立绘与职业六维预览。
// 点击开场白「开始求生」后进入；实时调用 spriteProvider.resolveAsync 缝合脸型/年纪/胸型素体 + 身高体型 + 服装 + 发型发色 + 配饰；
// 确认后提交 start (prologue: true, protagonist) 并直接跳转全屏 IGS 序章寻址流程。

import { BASE_TEMPLATE_META, buildWastelandV3Kit, groupBasesByRig } from '../../survival/sprite/kits.js';
import {
    DEFAULT_SKIN_PALETTE, skinToneName,
    checkPartConstraints, filterPartsForGender, filterPartsForRig, normalizeSpriteGender,
    resolvePartGender, resolvePartRig, rollRecipe, sanitizeRecipeGender,
} from '../../survival/sprite/recipe.js';
import { buildProtagonistProfile } from '../../survival/protagonist-profile.js';
import { describeOccupationStarterPreview } from '../../survival/survival-starter-deck.js';
import { localizeCombatCardName, localizeCombatText } from '../igs-ui/combat-terminology.js';
import { describeEffects } from '../igs-ui/combat-card-art.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';
import { getWelcomeHeroUrl, shelterCrestImg } from './camp-panel-icons.js';

export const PROTAGONIST_CREATOR_STYLE_ID = 'igs-survival-protagonist-creator-style';
export const PROTAGONIST_CREATOR_ROOT_ID = 'igs-survival-protagonist-creator';

const OCCUPATIONS = Object.freeze([
    {
        id: '退役工兵',
        label: '退役工兵',
        perk: '力量/体质 +3 · 起手废铁 +4',
        desc: '擅长筑墙抢修与机械拆解，面对突袭沉稳可靠。',
        defaultBio: '拆弹其实没什么压力，剪错了反正也不用写检讨。',
        preset: { outfit: 'engineer', gear: 'goggles', hair: 'short' },
        femPreset: { outfit: 'tactical_vest', gear: 'goggles', hair: 'ponytail' },
    },
    {
        id: '战地医护',
        label: '战地医护',
        perk: '智力/感知 +3 · 起手药品 +2',
        desc: '熟悉创伤清创与药剂调配，能稳住伤员与营地士气。',
        defaultBio: '我的手术至今零差评，反正没见过不满意的来投诉。',
        preset: { outfit: 'parka', gear: 'glasses', hair: 'short' },
        v3Preset: { outfit: 'masc_medic_coat', hair: 'short' },
        femPreset: { outfit: 'medic', gear: 'glasses', hair: 'bob' },
    },
    {
        id: '荒原斥候',
        label: '荒原斥候',
        perk: '敏捷 +3 · 起手口粮 +4',
        desc: '惯走旧国道与废墟暗巷，擅长寻址侦察与避险搜刮。',
        defaultBio: '在荒原迷路其实不可怕，前几任走丢的向导至今都没抱怨过。',
        preset: { outfit: 'engineer', gear: 'headset', hair: 'messy' },
        v3Preset: { outfit: 'masc_scout_poncho', hair: 'masc_messy_fringe' },
        femPreset: { outfit: 'fitted_jacket', gear: 'headset', hair: 'ponytail' },
    },
    {
        id: '拾荒木工',
        label: '拾荒木工',
        perk: '力量/感知 +2 · 起手木材 +6',
        desc: '眼里全是能拆的门框与梁木，起家建营效率最高。',
        defaultBio: '我把邻居的棺材拆了当门板，他到现在也没提过意见。',
        preset: { outfit: 'parka', gear: 'scarf', hair: 'short' },
        femPreset: { outfit: 'knit_sweater', gear: 'scarf', hair: 'long_wavy' },
    },
    {
        id: '暗巷猎手',
        label: '暗巷猎手',
        perk: '敏捷/感知 +3 · 口粮2 净水2',
        desc: '摸哨追踪，靠短刃与伏击抢占先机。',
        defaultBio: '我从不背后动刀，怪只怪他们老爱背对着我走路。',
        preset: { outfit: 'trench_coat', gear: 'bandana_mask', hair: 'masc_curtain' },
        v3Preset: { outfit: 'masc_hoodie_vest', hair: 'masc_swept_eye' },
        femPreset: { outfit: 'hoodie_worn', gear: 'bandana_mask', hair: 'pixie_short' },
    },
    {
        id: '磁暴电工',
        label: '磁暴电工',
        perk: '智力/感知 +3 · 废铁3 电力1',
        desc: '抢修电网，用拆下的线圈蓄电反击。',
        defaultBio: '最烦学徒偷懒，刚碰了下高压线就躺地上不肯起来干活。',
        preset: { outfit: 'engineer', gear: 'goggles', hair: 'masc_spiky' },
        v3Preset: { outfit: 'masc_mechanic_goggles', hair: 'masc_spiky' },
        femPreset: { outfit: 'mechanic_jumpsuit', gear: 'goggles', hair: 'hair_bun' },
    },
    {
        id: '机犬驯手',
        label: '机犬驯手',
        perk: '体质/魅力 +3 · 口粮2 废铁2',
        desc: '指挥机犬巡防、搜救与合围。',
        defaultBio: '我的铁狗从不咬好人，被它咬过的事后我都补发了通缉令。',
        preset: { outfit: 'guard_uniform', gear: 'headset', hair: 'short' },
        v3Preset: { outfit: 'masc_biker_leather', hair: 'masc_textured_crop' },
        femPreset: { outfit: 'work_overalls', gear: 'headset', hair: 'ponytail' },
    },
    {
        id: '短波联络员',
        label: '短波联络员',
        perk: '魅力/感知 +3 · 口粮2 药品1',
        desc: '监听求救信号，以广播协调攻守。',
        defaultBio: '每晚公频都有人喊救命，我把音量拧到零他们就没事了。',
        preset: { outfit: 'parka', gear: 'headset', hair: 'masc_slick' },
        v3Preset: { outfit: 'masc_knit_scarf', hair: 'masc_side_part' },
        femPreset: { outfit: 'knit_sweater', gear: 'headset', hair: 'side_braid' },
    },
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

function renderAbilityRadar(abilities) {
    const axes = ABILITY_META.map(({ key, label }, index) => {
        const angle = index * Math.PI / 3 - Math.PI / 2;
        const score = Number(abilities[key]) || 10;
        const point = (radius) => [150 + radius * Math.cos(angle), 107 + radius * Math.sin(angle)];
        return { key, label, score, point };
    });
    return `
      <svg class="igs-pc-radar" viewBox="0 -6 300 230" role="img" aria-label="六维能力">
        <g fill="none" stroke="rgba(236,234,228,.28)" stroke-width=".8">
          ${[20, 40, 60, 80].map((r) => `<polygon points="${axes.map((a) => a.point(r)).join(' ')}"/>`).join('')}
          ${axes.map(({ point }) => `<path d="M150 112 L${point(80)}"/>`).join('')}
        </g>
        <polygon class="igs-pc-radar-profile" points="${axes.map(({ point, score }) => point(80 * Math.min(1, score / 18))).join(' ')}"
          fill="rgba(236,234,228,.22)" stroke="#eceae4" stroke-width="1.4"/>
        ${axes.map(({ key, label, score, point }) => {
            const [x, y] = point(99);
            return `<text data-ability="${key}" x="${x}" y="${y}" text-anchor="middle" fill="#eceae4" font-size="12">
              ${label} ${score}<tspan x="${x}" dy="13" fill="rgba(236,234,228,.64)" font-size="10">(${formatAbilityMod(score)})</tspan>
            </text>`;
        }).join('')}
      </svg>`;
}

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
  padding: clamp(14px, 4vh, 40px) 4.5vw 4.8vh 3.75vw;
  background: radial-gradient(ellipse 52% 66% at 24% 46%, rgba(180,180,180,.13), transparent 74%),
    radial-gradient(ellipse 46% 52% at 78% 28%, rgba(130,130,130,.06), transparent 70%), #0c0d10;
  box-sizing: border-box; color: #eceae4; font: 13px/1.55 ${IGS_UI_FONT_SANS}; text-shadow: none;
  --rule: linear-gradient(90deg, rgba(236,234,228,.18), rgba(236,234,228,.03)) left bottom / 100% 1px no-repeat;
}
#${PROTAGONIST_CREATOR_ROOT_ID}[data-open="1"] { display: block; }
#${PROTAGONIST_CREATOR_ROOT_ID} * { box-sizing: border-box; }
:is(#${PROTAGONIST_CREATOR_ROOT_ID}, #${PROTAGONIST_CREATOR_ROOT_ID} *)::-webkit-scrollbar { width: 4px; height: 4px; }
:is(#${PROTAGONIST_CREATOR_ROOT_ID}, #${PROTAGONIST_CREATOR_ROOT_ID} *)::-webkit-scrollbar-track { background: transparent; }
:is(#${PROTAGONIST_CREATOR_ROOT_ID}, #${PROTAGONIST_CREATOR_ROOT_ID} *)::-webkit-scrollbar-thumb { background: rgba(180,200,220,.18); }
:is(#${PROTAGONIST_CREATOR_ROOT_ID}, #${PROTAGONIST_CREATOR_ROOT_ID} *)::-webkit-scrollbar-thumb:hover { background: rgba(180,200,220,.36); }
/* 标准属性的非 auto 值会覆盖 Chromium 的 4px 自定义滚动条。 */
@supports not selector(::-webkit-scrollbar) {
  #${PROTAGONIST_CREATOR_ROOT_ID}, #${PROTAGONIST_CREATOR_ROOT_ID} * {
    scrollbar-width: thin; scrollbar-color: rgba(180,200,220,.2) transparent;
  }
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell {
  height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 2.5vh;
}
#${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-head, .igs-pc-title-wrap, .igs-pc-preview-actions, .igs-pc-foot, .igs-pc-ap-head, .igs-pc-deck-head) {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-title { margin: 0; color: #eceae4; font: 500 18px ${IGS_UI_FONT_SERIF}; letter-spacing: .26em; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-step-tag { color: rgba(236,234,228,.5); font: 10.5px Consolas, monospace; letter-spacing: .22em; }
#${PROTAGONIST_CREATOR_ROOT_ID} button {
  appearance: none; border: 0; border-radius: 0; box-shadow: none; background: none; margin: 0;
  padding: 4px 0; font: inherit; letter-spacing: .1em; color: rgba(236,234,228,.64); cursor: pointer;
}
#${PROTAGONIST_CREATOR_ROOT_ID} button:disabled { opacity: .4; cursor: not-allowed; }
#${PROTAGONIST_CREATOR_ROOT_ID} button:is(:hover,:focus-visible):enabled,
#${PROTAGONIST_CREATOR_ROOT_ID} button[data-active="1"] { color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-actions { gap: clamp(10px, 2vw, 34px); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body {
  min-height: 0; display: grid; grid-template-columns: 41% minmax(0, 1fr); gap: 3.2vw;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col {
  position: relative; display: flex; flex-direction: column; justify-content: flex-end; min-height: 0; perspective: 1000px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col::before {
  content: ''; position: absolute; inset: -6% -10%; pointer-events: none;
  background: url("${HERO_BG}") center / cover; opacity: .42; filter: saturate(.18) brightness(.56) contrast(1.08);
  mask-image: radial-gradient(ellipse 68% 72% at 46% 44%, black 18%, rgba(0,0,0,.45) 56%, transparent 88%);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage {
  position: absolute; inset: 0; background: radial-gradient(ellipse closest-side, rgba(236,234,228,.12), transparent);
  transition: transform .25s ease-out;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage img {
  width: 100%; height: 100%; object-fit: contain; object-position: center top;
  filter: contrast(1.04) drop-shadow(0 18px 42px rgba(0,0,0,.65));
  mask-image: linear-gradient(black 74%, rgba(0,0,0,.82) 81%, rgba(0,0,0,.15) 90%, transparent 96%);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance {
  position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 12px 7%; margin: 0 4%;
  color: rgba(236,234,228,.64); text-shadow: 0 1px 5px #030608;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-meta { grid-column: 1/-1; font-size: 12px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-meta strong { color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} summary {
  display: flex; justify-content: space-between; gap: 8px; list-style: none; cursor: pointer;
  background: var(--rule); padding-bottom: 7px; letter-spacing: .12em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} summary::-webkit-details-marker { display: none; }
#${PROTAGONIST_CREATOR_ROOT_ID} summary span { color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(summary:hover, details[open] summary) { color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance .igs-pc-section {
  position: absolute; inset: auto -4% calc(100% + 6px); max-height: 52vh; overflow: auto; padding: 14px 4%;
  background: rgba(16,18,22,.9); backdrop-filter: blur(12px);
}
/* 桌面展开选项时仅替换职业区，保留姓名、性别和确认操作。 */
@media (min-width: 851px) {
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance { position: static; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance > * { z-index: 1; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col:has(details[open]) + .igs-pc-form-col > .igs-pc-section > :not(.igs-pc-identity) { display: none; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance .igs-pc-section {
    inset: 84px auto 68px calc(100% + 3.2vw); max-height: none;
    width: calc(100% * 59 / 41 - 3.2vw); padding: 0 8px 0 0;
    background: none; backdrop-filter: none;
  }
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-group-box { padding: 8px 0; background: var(--rule); }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-chips, .igs-pc-swatches, .igs-pc-body-options) {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px 14px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip[data-active="1"] { text-decoration: underline currentColor; text-underline-offset: 4px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch { width: 18px; height: 18px; border-radius: 50%; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch[data-active="1"] { box-shadow: 0 0 6px #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-identity {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; background: var(--rule);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-identity input { flex: 1 1 140px; min-width: 0; background: none; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-gender {
  display: flex; align-items: center; gap: 4px; color: rgba(236,234,228,.64); letter-spacing: .16em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-gender span { margin-right: 12px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-gender button {
  padding: 7px 18px; font-size: 16px; color: inherit; border-radius: 4px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-gender button[aria-pressed="true"] {
  background: rgba(236,234,228,.14); color: #eceae4; font-weight: 600;
}
#${PROTAGONIST_CREATOR_ROOT_ID} :is(button,summary) { outline: none; }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(button,summary):focus-visible { text-shadow: 0 0 8px rgba(236,234,228,.7); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage img:not([src]) { visibility: hidden; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-form-col { display: flex; flex-direction: column; min-height: 0; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-form-col > .igs-pc-section { overflow: auto; flex: 1; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-input {
  display: block; width: 100%; height: auto; margin: 0; border: 0; border-radius: 0; padding: 5px 0;
  font: 13px/1.75 ${IGS_UI_FONT_SANS}; letter-spacing: .04em; color: rgba(236,234,228,.76);
  background: var(--rule); box-shadow: none; resize: vertical; user-select: text;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-input:focus { outline: none; color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} [data-pc-input="name"] {
  font: 500 clamp(32px, 3.6vw, 52px)/1.15 ${IGS_UI_FONT_SERIF}; letter-spacing: .26em; color: #eceae4;
}
#${PROTAGONIST_CREATOR_ROOT_ID} [data-pc-input="bio"] { padding: 3px 0; line-height: 1.55; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-sec-title {
  margin: 10px 0 7px; color: rgba(236,234,228,.64); font-size: 11.5px; letter-spacing: .22em;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px 8px; margin-bottom: 7px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card {
  display: grid; align-content: start; gap: 3px; text-align: left; padding: 8px 10px; background: rgba(236,234,228,.035);
  font-size: 15px; line-height: 1.4; color: #eceae4; transition: background .2s;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card:hover { background: rgba(236,234,228,.08); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card[data-active="1"] {
  background: linear-gradient(110deg, rgba(236,234,228,.22), rgba(236,234,228,.1)); color: #eceae4;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-perk { font-size: 11.5px; letter-spacing: .02em; color: rgba(236,234,228,.64); text-wrap: balance; }
#${PROTAGONIST_CREATOR_ROOT_ID} [data-active="1"] .igs-pc-occ-perk { color: #eceae4; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-auto-profile { display: grid; grid-template-columns: 44% 1fr; gap: 0 4%; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-head { grid-column: 1/-1; color: rgba(236,234,228,.76); margin-top: 8px; }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-ap-traits, .igs-pc-ap-skills) { display: flex; flex-wrap: wrap; gap: 4px 12px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px 8px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-radar { display: block; width: 100%; max-height: clamp(174px, 22vh, 198px); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-spec-badge { display: block; margin: 0 0 7px; font-size: 14px; line-height: 1.45; letter-spacing: .08em; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-ap-spec-badge small { display: block; margin-top: 3px; color: rgba(236,234,228,.64); letter-spacing: .03em; }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-ap-skills, .igs-pc-deck-preview) { color: rgba(236,234,228,.64); font-size: 12px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-head { padding: 5px 0; margin: 5px 0; color: #eceae4; background: var(--rule); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card { color: #eceae4; white-space: nowrap; }
#${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-deck-qty, .igs-pc-deck-cost) { color: rgba(236,234,228,.64); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-foot { padding-top: 10px; flex-wrap: wrap; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-status { color: rgba(236,234,228,.64); font-size: 12px; letter-spacing: .08em; }
#${PROTAGONIST_CREATOR_ROOT_ID} [data-primary="1"] {
  margin-left: auto; font: 500 clamp(18px, 1.65vw, 26px)/1.35 ${IGS_UI_FONT_SERIF}; color: #eceae4;
  padding-bottom: 10px; letter-spacing: .16em;
  background: linear-gradient(270deg, rgba(236,234,228,.78), rgba(236,234,228,.24) 68%, transparent) right bottom / 100% 1px no-repeat;
}
@media (max-width: 1150px) {
  #${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-occ-grid, .igs-pc-deck-cards) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 850px) {
  #${PROTAGONIST_CREATOR_ROOT_ID} { overflow: auto; padding: 16px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell { height: auto; display: block; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-head { flex-wrap: wrap; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-actions { flex-wrap: wrap; }
  #${PROTAGONIST_CREATOR_ROOT_ID} :is(.igs-pc-head, .igs-pc-foot) button { min-width: 40px; min-height: 40px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-radar { max-height: 230px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-radar tspan { font-size: 12px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-step-tag { display: none; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body { display: block; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-form-col > .igs-pc-section { flex: auto; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col { height: max(460px, 72vh); margin-bottom: 24px; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-appearance .igs-pc-section { max-height: max(260px, 36vh); }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-auto-profile { display: block; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col::before { inset-inline: 0; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card { padding: 10px 8px; }

}
`;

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

    const defaultKitId = spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || 'wasteland-v3';
    const activeKit = spriteProvider?.getKit?.(defaultKitId) || buildWastelandV3Kit();
    const form = {
        scenario: 'open_wasteland',
        difficulty: 'standard',
        name: '林野',
        occupation: '退役工兵',
        bio: OCCUPATIONS[0].defaultBio,
        kitId: activeKit.kitId,
        recipe: rollRecipe(activeKit, {
            seed: 'protagonist-init',
            gender: activeKit.kitId === 'wasteland-v3' ? 'masc' : null,
            overrides: activeKit.kitId === 'wasteland-v3' ? { base: 'masc_young', ...OCCUPATIONS[0].preset } : {},
        }).recipe,
    };
    form.recipe.gender ||= 'masc';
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
        return spriteProvider?.getKit?.(form.kitId) || activeKit;
    }

    function isPartAllowedInCreator(kit, picks, layerId, part) {
        if (!kit || !part) return true;
        if (layerId === 'base') return true;
        const layerMap = new Map((kit.layers || []).map((l) => [l.id, l]));
        const others = { ...(picks || {}) };
        delete others[layerId];
        return checkPartConstraints(layerId, part, others, layerMap).ok;
    }

    function applyOccupationPreset(kit, occ) {
        if (!kit.layers.some(l => l.id === 'base')) return;
        const preset = form.recipe.gender === 'fem' ? occ.femPreset
            : (kit.kitId === 'wasteland-v3' && occ.v3Preset) || occ.preset;
        form.recipe.picks = sanitizeCreatorPicks(kit, { ...form.recipe.picks, ...preset });
    }

    function sanitizeCreatorPicks(kit, picks) {
        if (!kit || !picks) return picks;
        const next = sanitizeRecipeGender(kit, { ...form.recipe, picks }, form.recipe.gender, { firstSafe: true }).picks;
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
            gender: resolvePartGender(part, 'base'),
            rig: resolvePartRig(part),
            // 两套旧素体以职业命名，选择器直接用其已有的五官特征，保留立绘 ID。
            shortLabel: ['暗巷刺客', '废土女战士'].includes(pm?.shortLabel) && pm.faceShape
                ? pm.faceShape
                : pm?.shortLabel || builtin?.shortLabel || part.label || part.id,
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
        const part = baseLayer?.parts?.find((p) => p.id === form.recipe.picks.base);
        if (part) return resolveBaseMetaForPart(part);
        return form.recipe.gender === 'fem' ? BASE_TEMPLATE_META.fem_young : BASE_TEMPLATE_META.masc_young;
    }

    let previewRequestSeq = 0;

    async function refreshPreview() {
        const kit = getKit();
        if (!spriteProvider || !kit) return;
        const reqToken = ++previewRequestSeq;
        const res = await spriteProvider.resolveAsync(form.name || '主角', '平和', {
            kitId: kit.kitId,
            recipe: form.recipe,
            gender: form.recipe.gender,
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
            /男性|女性/.test(baseMeta.ageGroup) ? baseMeta.ageGroup : baseMeta.ageGroup + (form.recipe.gender === 'fem' ? '女性' : '男性'),
            baseMeta.faceShape,
            ...(kit.style?.composeMode === 'pixel-locked' ? [] : [`身高${hLabel}`, bLabel, bustLabel]),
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
        const isPixelLocked = kit?.style?.composeMode === 'pixel-locked';
        const gearLayer = !isPixelLocked && kit?.layers?.find((l) => l.id === 'gear' && Array.isArray(l.parts) && l.parts.length);
        if (!gearLayer) delete form.recipe.picks.gear;
        const extraLayers = (kit?.layers || []).filter((l) => !l.hiddenInUi && !['base', 'outfit', 'hair', 'gear'].includes(l.id)
            && !(isPixelLocked && l.id === 'hair_back'));
        const skinColors = kit?.palettes?.skin?.length ? kit.palettes.skin : DEFAULT_SKIN_PALETTE;
        const hairColors = kit?.palettes?.[hairLayer?.paletteKey || 'hair'] || [];
        const outfitColors = kit?.palettes?.[outfitLayer?.paletteKey || 'outfit'] || [];

        const gender = form.recipe.gender;
        const bodyLayer = baseLayer || kit?.layers?.find(l => l.id === 'portrait');
        const genders = ['masc', 'fem'].filter(g => filterPartsForGender(bodyLayer?.parts, g, bodyLayer?.id).length);
        const bases = filterPartsForGender(baseLayer?.parts, gender, 'base').map(resolveBaseMetaForPart);

        const scenNames = { open_wasteland: '开放式废土序章', shelter: '旧砖窑营火', caravan: '翻覆商队残部', ruin_outpost: '旧哨站废墟' };
        const diffNames = { relaxed: '休整模式', standard: '标准求生', hard: '焦土硬核' };
        const baseMeta = getCurrentBaseMeta();
        const candidates = (layer) => filterPartsForRig(filterPartsForGender(layer.parts, gender, layer.id), baseMeta.rig);
        const isFem = baseMeta.gender === 'fem';
        const baseGroups = isPixelLocked ? groupBasesByRig(bases)
            : [{ label: isFem ? '女性素体' : '男性素体', parts: bases }];
        const isChild = isChildBase(kit, form.recipe.picks.base);
        const curBust = form.recipe.body?.bust || baseMeta.defaultBust || 'medium';

        const autoProfile = buildProtagonistProfile({
            name: form.name,
            occupation: form.occupation,
            bio: form.bio,
        });
        const starterDeckPreview = describeOccupationStarterPreview(form.occupation);
        const heroSkillSummary = describeEffects(starterDeckPreview.heroSkillEffects, 'wasteland');

        const openGroup = el.querySelector('.igs-pc-appearance details[open]')?.id;
        const scrollTop = el.querySelector('.igs-pc-appearance details[open] .igs-pc-section')?.scrollTop;
        const partLabel = (layer) => layer?.parts.find((p) => p.id === form.recipe.picks[layer.id])?.label;
        el.innerHTML = `
          <div class="igs-pc-shell">
            <div class="igs-pc-head">
              <div class="igs-pc-title-wrap">
                ${shelterCrestImg(32, 'igs-pc-crest')}
                <h2 class="igs-pc-title">主角档案</h2>
              <span class="igs-pc-step-tag">DOSSIER // 00-A</span>
            </div>
            <div class="igs-pc-preview-actions">
              <button type="button" class="igs-pc-btn" data-pc-action="reroll">随机外观</button>
              <button type="button" class="igs-pc-btn" data-pc-action="apply-face-pairing">推荐搭配</button>
                  <button type="button" class="igs-pc-btn" data-pc-action="toggle-wound" title="仅预览受伤时的立绘绷带效果，开局默认无伤">${previewWounds ? '隐藏战伤预览' : '预览战伤'}</button>
                <button type="button" class="igs-pc-btn" data-pc-action="close" ${submitting ? 'disabled' : ''}>返回</button>
            </div>
            </div>
            <div class="igs-pc-body">
              <div class="igs-pc-preview-col">
                <div class="igs-pc-stage">
                  <img data-pc-preview-img ${previewUrl ? `src="${escapeHtml(previewUrl)}"` : ''} alt="主角立绘" />
                </div>
              <div class="igs-pc-appearance">
                <div class="igs-pc-preview-meta">
                  <strong data-pc-preview-name>${escapeHtml(form.name || '未命名')}</strong> · ${escapeHtml(buildAppearanceSummary())}
                </div>
                <details name="igs-pc-appearance" id="igs-pc-body">
                  <summary>${isPixelLocked ? '五官 / 脸型' : '体型'}<span>${escapeHtml(baseMeta.shortLabel)}</span></summary>
                  <div class="igs-pc-section">
                  ${bases.length ? `
                    ${baseGroups.map(({ label, parts }) => `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">${escapeHtml(label)}</div>
                      <div class="igs-pc-chips">
                        ${parts.map((m) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="base" data-part="${escapeHtml(m.id)}" data-active="${form.recipe.picks.base === m.id ? '1' : '0'}">${escapeHtml(m.shortLabel)}</button>
                        `).join('')}
                      </div>
                    </div>
                    `).join('')}
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">肤色</div>
                      <div class="igs-pc-swatches">
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-color" data-layer="skin" data-color="" data-active="${!form.recipe.palette?.skin ? '1' : '0'}">原色</button>
                        ${skinColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="skin" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.skin === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(skinToneName(c) || c)}"></button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${isPixelLocked ? '' : `
                  <div class="igs-pc-group-box">
                    <div class="igs-pc-sub-label">体格参数</div>
                    <div class="igs-pc-body-options">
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
                  `}
                  </div>
                </details>
                ${hairLayer ? `
                <details name="igs-pc-appearance" id="igs-pc-hair">
                  <summary>发型<span>${escapeHtml(partLabel(hairLayer) || '默认')}</span></summary>
                  <div class="igs-pc-section">
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">${hairLayer.tintable === false ? '发型' : '发型 & 发色'}</div>
                      <div class="igs-pc-chips">
                        ${candidates(hairLayer).map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="hair" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.hair === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                      ${hairLayer.tintable === false ? '' : `<div class="igs-pc-swatches">
                        ${hairColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="hair" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.hair === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>`}
                    </div>
                  </div>
                </details>` : ''}
                ${outfitLayer ? `
                <details name="igs-pc-appearance" id="igs-pc-outfit">
                  <summary>服装<span>${escapeHtml(partLabel(outfitLayer) || '贴身背心')}</span></summary>
                  <div class="igs-pc-section">
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">${outfitLayer.tintable === false ? '服装' : '服装 & 服色'}</div>
                      <div class="igs-pc-chips">
                        ${isPixelLocked && outfitLayer.required ? '' : `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="" data-active="${!form.recipe.picks.outfit ? '1' : '0'}">贴身背心</button>`}
                        ${candidates(outfitLayer).map((p) => {
                          const allowed = isPartAllowedInCreator(kit, form.recipe.picks, 'outfit', p);
                          return `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.outfit === p.id ? '1' : '0'}" ${allowed ? '' : 'disabled title="当前素体不可选用"'}>${escapeHtml(p.label)}</button>`;
                        }).join('')}
                      </div>
                      ${outfitLayer.tintable === false ? '' : `<div class="igs-pc-swatches">
                        <button type="button" class="igs-pc-chip" style="height:22px;padding:0 8px;font-size:11px;" data-pc-action="pick-color" data-layer="outfit" data-color="" data-active="${!form.recipe.palette?.outfit ? '1' : '0'}">原色</button>
                        ${outfitColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="outfit" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.outfit === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>`}
                    </div>
                  </div>
                </details>` : ''}
                ${gearLayer || extraLayers.length ? `
                <details name="igs-pc-appearance" id="${gearLayer ? 'igs-pc-gear' : 'igs-pc-extra'}">
                  <summary>${gearLayer ? '配饰' : '其他'}<span>${escapeHtml(gearLayer ? partLabel(gearLayer) || '无配饰' : partLabel(extraLayers[0]) || '')}</span></summary>
                  <div class="igs-pc-section">
                  ${gearLayer ? `
                    <div class="igs-pc-group-box">
                      <div class="igs-pc-sub-label">配饰</div>
                      <div class="igs-pc-chips">
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="gear" data-part="" data-active="${!form.recipe.picks.gear ? '1' : '0'}">无配饰</button>
                        ${candidates(gearLayer).map((p) => `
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
                        ${candidates(layer).map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="${escapeHtml(layer.id)}" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks[layer.id] === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                    </div>
                  `).join('')}
                  </div>
                </details>` : ''}
              </div>
              </div>

              <div class="igs-pc-form-col">
                <div class="igs-pc-section">
                  <div class="igs-pc-identity">
                    <input type="text" aria-label="姓名" class="igs-pc-input" data-pc-input="name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="代号或姓名" />
                    ${genders.length ? `<div class="igs-pc-gender" role="group" aria-label="性别">
                      <span>性别</span>
                      ${genders.map(g => `
                        <button type="button" data-pc-action="pick-gender" data-gender="${g}" aria-pressed="${gender === g}">${g === 'masc' ? '男性' : '女性'}</button>
                      `).join('')}
                    </div>` : ''}
                  </div>
                  <div class="igs-pc-sec-title">出身职业</div>
                  <div class="igs-pc-occ-grid">
                    ${OCCUPATIONS.map((occ) => `
                      <button type="button" class="igs-pc-occ-card" data-pc-action="pick-occ" data-occ="${escapeHtml(occ.id)}" data-active="${form.occupation === occ.id ? '1' : '0'}" aria-pressed="${form.occupation === occ.id}" title="${escapeHtml(occ.desc)}">
                        <span class="igs-pc-occ-name">${escapeHtml(occ.label)}</span>
                        <span class="igs-pc-occ-perk">${escapeHtml(occ.perk)}</span>
                      </button>
                    `).join('')}
                  </div>

                  <textarea class="igs-pc-input" data-pc-input="bio" aria-label="简述" rows="2" maxlength="120" placeholder="背景或性格">${escapeHtml(form.bio)}</textarea>
                  <div class="igs-pc-auto-profile" data-protagonist-auto-profile="1" data-occ="${escapeHtml(autoProfile.occupation)}">
                    <div class="igs-pc-ap-head">
                      <span>职业档案 · ${escapeHtml(autoProfile.occupation)}</span>
                      <span class="igs-pc-ap-traits">
                        ${(autoProfile.traits || []).map((t) => `<span class="igs-pc-ap-trait" data-pc-trait="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('')}
                      </span>
                    </div>
                    <div class="igs-pc-ap-abilities">
                    <div class="igs-pc-sec-title">六维能力</div>
                    ${renderAbilityRadar(autoProfile.abilities)}
                    </div>
                    <div class="igs-pc-ap-specs">
                    <div class="igs-pc-sec-title">核心专精</div>
                    ${(autoProfile.specialties || []).map((sp) => `
                      <span class="igs-pc-ap-spec-badge" data-specialty-id="${escapeHtml(sp.id)}">
                        ${escapeHtml(sp.name)}${sp.bonusLabel ? ` · ${escapeHtml(sp.bonusLabel)}` : ''}
                        <small>${escapeHtml(sp.desc || '')}</small>
                      </span>
                    `).join('')}
                    <div class="igs-pc-ap-skills">
                      <span>自带技能：</span>
                      ${(autoProfile.skills || []).map((sk) => `<span class="igs-pc-ap-skill">${escapeHtml(sk)}</span>`).join('')}
                    </div>
                  </div>
                </div>
                  <div class="igs-pc-deck-preview" data-pc-starter-deck>
                    <div class="igs-pc-deck-head">
                      <span>初始卡组 (${starterDeckPreview.deckSize})</span>
                      <span>基础生命 ${starterDeckPreview.hp}</span>
                    </div>
                    <div class="igs-pc-deck-meta">
                      被动：<strong>${escapeHtml(localizeCombatText(starterDeckPreview.classPassiveName, 'wasteland'))}</strong> ｜ 技能：<strong>${escapeHtml(localizeCombatText(starterDeckPreview.heroSkillName, 'wasteland'))}</strong>${heroSkillSummary ? `（${escapeHtml(heroSkillSummary)}）` : ''}
                    </div>
                    <div class="igs-pc-deck-cards">
                      ${starterDeckPreview.cards.map((c) => `
                        <span class="igs-pc-deck-card" data-type="${escapeHtml(c.type)}" title="${escapeHtml(describeEffects(c.effects, 'wasteland'))}">
                          <span class="igs-pc-deck-cost">${escapeHtml(c.cost)}费</span>
                          <span>${escapeHtml(localizeCombatCardName(c, 'wasteland'))}</span>
                          <span class="igs-pc-deck-qty">×${c.copies}</span>
                        </span>
                      `).join('')}
                    </div>
                  </div>
                </div>
              <div class="igs-pc-foot">
                <span class="igs-pc-status" data-pc-status>${escapeHtml(statusMessage || `${scenNames[form.scenario] || form.scenario} · ${diffNames[form.difficulty] || form.difficulty}`)}</span>
                <button type="button" class="igs-pc-btn" data-primary="1" data-pc-action="confirm" ${submitting ? 'disabled' : ''}>${submitting ? '启程中…' : '确认建档 · 进入灰烬纪元'}</button>
              </div>
            </div>
          </div>
        </div>
        `;
        if (openGroup) {
            const group = el.querySelector(`#${openGroup}`);
            if (group) {
                group.open = true;
                group.querySelector('.igs-pc-section').scrollTop = scrollTop;
            }
        }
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
        const rolled = rollRecipe(kit, { gender: form.recipe.gender, seed: `pc-kit-${kit.kitId}-${Date.now()}` });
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
                const res = rollRecipe(kit, { gender: form.recipe.gender, seed: `pc-roll-${Date.now()}-${rollSeq}` });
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
                applyOccupationPreset(kit, occ);
                render();
                await refreshPreview();
            }
            return;
        }
        if (action === 'pick-part' || action === 'pick-gender') {
            const kit = getKit();
            const gender = normalizeSpriteGender(btn.dataset.gender);
            if (gender && gender === form.recipe.gender) return;
            const bodyLayer = kit.layers.find(l => l.id === 'base') || kit.layers.find(l => l.id === 'portrait');
            const layer = gender ? bodyLayer?.id : btn.getAttribute('data-layer');
            const part = gender ? filterPartsForGender(bodyLayer?.parts, gender, layer)[0]?.id : btn.getAttribute('data-part');
            if (gender && !part) return;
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
            if (!part) delete form.recipe.picks[layer];
            else form.recipe.picks[layer] = part;
            if (layer === 'base' || layer === 'portrait') {
                const selected = bodyLayer.parts.find(p => p.id === part);
                const meta = resolveBaseMetaForPart(selected);
                if (gender) form.recipe.gender = gender;
                form.recipe.body = {
                    height: meta.defaultHeight,
                    build: meta.defaultBuild,
                    ...(form.recipe.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
                };
                if (part === 'masc_older') form.recipe.palette = { ...(form.recipe.palette || {}), hair: kit.kitId === 'wasteland-v3' ? '#a9b0ba' : '#7f8389' };
                if (gender) applyOccupationPreset(kit, OCCUPATIONS.find(o => o.id === form.occupation));
                else form.recipe.picks = sanitizeCreatorPicks(kit, form.recipe.picks);
                previewUrl = '';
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
                        gender: form.recipe.gender,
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
                        gender: form.recipe.gender === 'fem' ? '女' : '男',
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
                const rolled = rollRecipe(nextKit, { gender: form.recipe.gender, seed: `pc-init-${nextKit.kitId}` });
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
