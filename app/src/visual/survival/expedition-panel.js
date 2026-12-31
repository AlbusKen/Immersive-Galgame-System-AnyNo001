// 亲征从规划页直接进入地图；保留代行和旧存档的多段探险。

import { getRegionSurveyMapUrl, getDestinationBgSpec } from './camp-panel-icons.js';
import { activeSquadIds, evaluateAwayRisk, isDetained, isProtagonistAway } from '../../survival/camp-intrigue-engine.js';
import { getSurvivorVitalTier } from '../../survival/survivor-vitals.js';
import { resolveSurvivorSpecialties } from '../../survival/specialty-bonuses.js';
import { previewCampSkillCheck, resolveProtagonistStatScore } from '../../survival/camp-skill-check.js';
import { deriveDefaultAbilities } from '../../survival/survivor-engine.js';
import { getCraftRecipe } from '../../survival/camp-arsenal.js';
import { computeRegionMapCoord, getRegionTraitDefs, RING_BUDGET_CONFIG } from '../../survival/region-compiler.js';
import { TIME_SLOTS } from '../../survival/clock.js';
import { activeSpire, getAvailableDestinations, getUnlockedRegionRings, resolveDestinationById } from '../../survival/expedition-planner.js';
import { computeExpeditionCarryState } from '../../survival/spire-map-engine.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';
import { mountEventTransition } from './survival-igs-hud.js';

export const EXPEDITION_PANEL_STYLE_ID = 'igs-survival-expedition-panel-style';
export const EXPEDITION_PANEL_ROOT_ID = 'igs-survival-expedition-panel';

// 两个入口共用同一套规划舞台，派遣与战报仍由各自原有的控制器处理。
export const EXPEDITION_PLAN_CSS = `
.igs-exp-plan {
  --paper: #eceae4; --cold: rgba(236,234,228,.86); --rust: #d96b6b; --gutter: clamp(18px,4vw,58px);
  --song: "Noto Serif SC","Songti SC","SimSun",${IGS_UI_FONT_SERIF};
  position: relative; display: grid; grid-template-rows: 56% 44%; width: 100%; height: 100%;
  min-height: 680px; overflow: hidden; background: #111317; color: var(--paper);
  font: 13px/1.45 ${IGS_UI_FONT_SANS}; font-variant-numeric: tabular-nums;
}
.igs-exp-plan ::-webkit-scrollbar { width: 4px; height: 4px; }
.igs-exp-plan ::-webkit-scrollbar-track { background: transparent; }
.igs-exp-plan ::-webkit-scrollbar-thumb { background: rgba(180,200,220,.18); }
@supports not selector(::-webkit-scrollbar) {
  .igs-exp-plan * { scrollbar-width: thin; scrollbar-color: rgba(180,200,220,.2) transparent; }
}
.igs-exp-plan button, .igs-exp-plan summary {
  margin: 0; border: 0; background: none; box-shadow: none; color: inherit;
  font: inherit; padding: 0; cursor: pointer; text-shadow: 0 2px 12px #000; letter-spacing: .1em;
}
.igs-exp-plan summary { list-style: none; }
.igs-exp-plan summary::-webkit-details-marker { display: none; }
.igs-exp-plan button:disabled { opacity: .4; cursor: not-allowed; }
.igs-exp-plan :is(button,summary):focus { outline: none; }
.igs-exp-plan :is(button,summary):focus-visible { filter: drop-shadow(0 0 4px #eceae477); }
.igs-exp-plan :is(button:not(:disabled),summary):hover { color: var(--paper); text-shadow: 0 0 12px #eceae466; }
.igs-exp-plan .igs-exp-scene { position: relative; overflow: hidden; }
.igs-exp-scene .igs-exp-landscape, .igs-exp-scene::after { position: absolute; inset: 0; pointer-events: none; }
.igs-exp-scene .igs-exp-landscape img { width: 100%; height: 100%; object-fit: cover; transform: scale(1.02); filter: saturate(.2) contrast(1.16) brightness(.76); }
.igs-exp-scene::after {
  content: ''; background: linear-gradient(180deg,#070a0e9e,#090c1024 30%,#090c1085 72%,#090c10),
    linear-gradient(90deg,#080b0fd6,#080b0f6b 38%,#080b0f29 64%,#080b0fdb);
}
.igs-exp-story { position: absolute; z-index: 1; top: 11.5%; bottom: 8%; overflow-y: auto; left: var(--gutter); width: 42%; color: rgba(236,234,228,.78); }
.igs-exp-kicker { color: rgba(236,234,228,.64); font-size: 11.5px; letter-spacing: .32em; }
.igs-exp-story .igs-exp-headline { color: var(--paper); font: 500 clamp(30px,min(4vw,6.7vh),54px)/1.1 var(--song); letter-spacing: .09em; margin: 14px 0 16px; text-shadow: 0 4px 26px #000; }
.igs-exp-story .igs-exp-facts { font-size: 14.5px; letter-spacing: .13em; color: rgba(236,234,228,.64); }
.igs-exp-story .igs-exp-blurb { margin: 20px 0; max-width: 500px; font-size: 14px; line-height: 1.85; text-shadow: 0 2px 12px #000; }
.igs-exp-story strong { color: #eceae4; font-weight: 500; letter-spacing: .08em; }
.igs-exp-story .igs-exp-features { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 12px; font-size: 12px; }
.igs-exp-sites {
  position: absolute; z-index: 1; inset: 0 0 0 48%; display: flex; flex-direction: column; align-items: center;
  padding: 6px 14px 12px; isolation: isolate; background: linear-gradient(90deg, transparent, #111317d9 28%);
}
.igs-exp-sites::before {
  content: ''; position: absolute; inset: 0; z-index: -1; background: var(--igs-region-survey-bg, url("${getRegionSurveyMapUrl()}")) center / cover;
  filter: grayscale(1); opacity: .84;
  mask-image: linear-gradient(90deg, transparent, #0005 10%, #000 30%), linear-gradient(transparent, #000 16%, #000 80%, transparent);
  mask-composite: intersect;
}
.igs-exp-atlas { position: relative; flex: 1; width: 100%; container-type: size; }
.igs-exp-map { position: absolute; inset: 0; margin: auto; width: min(100cqw,100cqh); height: min(100cqw,100cqh); container-type: inline-size; }
.igs-exp-plan .igs-exp-ring-tabs { display: flex; justify-content: center; gap: clamp(8px,2vw,24px); }
.igs-exp-plan .igs-exp-ring-tab { min-height: 36px; white-space: nowrap; font-size: 12px; letter-spacing: .04em; color: #eceae4ac; }
.igs-exp-plan .igs-exp-ring-tab[data-active="1"] { color: var(--paper); font-weight: 600; text-decoration: underline #eceae480; text-underline-offset: 4px; }
.igs-exp-map .igs-exp-orbit { position: absolute; inset: var(--inset); border-radius: 50%; box-shadow: inset 0 0 0 1px #eceae426; pointer-events: none; }
.igs-exp-base, .igs-exp-map .igs-exp-site {
  position: absolute; left: var(--x,50%); top: var(--y,50%); transform: translate(-50%,-50%);
  display: grid; align-content: center; justify-items: center; gap: 7px; width: max(44px,18%); height: 44px;
  font: 500 clamp(11px,3.4cqw,14px)/1.2 var(--song); letter-spacing: 0; text-shadow: 0 1px 3px #000, 0 0 8px #000; color: #eceae4;
}
.igs-exp-base::before, .igs-exp-site i { content: ''; display: block; width: 7px; height: 7px; background: currentColor; transform: rotate(45deg); }
.igs-exp-site i { position: relative; border-radius: 50%; transform: none; box-shadow: 0 0 6px #0008; }
.igs-exp-site[data-risk="high"] i { background: #d96b6b; }
.igs-exp-site span { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.igs-exp-map .igs-exp-site[aria-pressed="true"] { color: var(--paper); font-weight: 700; z-index: 1; }
.igs-exp-site:is([aria-pressed="true"],:focus-visible,:hover) i::after, .igs-exp-site[aria-pressed="true"] i::before {
  content: ''; position: absolute; inset: -5px; border-radius: 50%; box-shadow: 0 0 0 1px #eceae4cc, 0 0 10px #eceae455;
}
@media (prefers-reduced-motion: no-preference) {
  .igs-exp-site[aria-pressed="true"] i::before { animation: igs-exp-beacon 2.4s ease-out infinite; }
}
@keyframes igs-exp-beacon { from { opacity: .8; } to { opacity: 0; transform: scale(1.9); } }
.igs-exp-plan :is(.igs-exp-story,[aria-pressed="true"]) .igs-exp-risk, .igs-exp-plan [data-danger="1"], .igs-exp-injury { color: var(--rust); }
.igs-exp-lower { display: grid; grid-template-columns: minmax(0,1fr) clamp(322px,27vw,388px); gap: 3vw; padding: 0 var(--gutter) 22px; }
.igs-exp-formation { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.igs-exp-formation .igs-exp-kicker { margin-bottom: 4px; }
.igs-exp-formation .igs-exp-kicker span { margin-left: 16px; color: #eceae4; font-size: 13px; letter-spacing: .1em; }
.igs-exp-people { flex: 1; display: flex; align-items: stretch; overflow: auto; gap: 12px; }
.igs-exp-people .igs-exp-member {
  flex: 1 0 150px; max-width: 204px; min-width: 0; overflow: hidden;
  display: flex; flex-direction: column; text-align: left; justify-content: flex-end; padding: 0 5px 3px; position: relative;
  cursor: pointer; letter-spacing: .1em; text-shadow: 0 2px 12px #000; outline: none;
}
.igs-exp-member span { min-width: 0; max-width: 100%; }
.igs-exp-member[aria-disabled="true"] { cursor: not-allowed; }
.igs-exp-member[data-selected="0"]:not(:hover,:focus-within) > span:not(.igs-exp-skill,.igs-exp-figure) { opacity: .66; }
:is(.igs-exp-plan,.igs-camp-shell) :is(.igs-exp-member,.igs-exp-passive-chip):focus-visible { outline: none; box-shadow: inset 0 0 12px #eceae42b; }
.igs-exp-member .igs-exp-figure { position: relative; flex: 1; width: 100%; min-height: 75px; max-height: 235px; background: radial-gradient(ellipse 68% 64% at 50% 62%,#ffffff12,transparent 82%); }
.igs-exp-member .igs-exp-figure img { position: absolute; width: 100%; height: 100%; object-fit: contain; object-position: center bottom; filter: none; mask-image: linear-gradient(#000 70%,transparent); }
.igs-exp-figure small { position: relative; font-size: 10.5px; letter-spacing: 2px; }
.igs-exp-person { display: flex; align-items: baseline; justify-content: space-between; width: 100%; margin-top: 0; position: relative; font: 500 20px/1.35 var(--song); }
.igs-exp-injury { flex: none; font: 600 11.5px ${IGS_UI_FONT_SANS}; }
.igs-exp-name, .igs-exp-role { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.igs-exp-role { font-size: 12px; color: rgba(236,234,228,.64); }
.igs-exp-skill { display: flex; flex: none; flex-wrap: wrap; gap: 4px; min-height: 22px; margin-top: 6px; }
.igs-exp-member .igs-exp-skill .igs-exp-passive-chip { padding-inline: 2px; }
:is(.igs-exp-plan,.igs-camp-shell) .igs-exp-passive-chip {
  flex: none; max-width: 100%; padding: 3px 5px; margin: 0; border: none; border-radius: 7px; cursor: pointer;
  background: rgba(255,255,255,0.065); color: #eceae4; font: 400 11.5px/1.35 ${IGS_UI_FONT_SANS};
  letter-spacing: normal; text-shadow: none; overflow-wrap: anywhere; pointer-events: auto;
}
.igs-exp-passive-chip:is(:hover,:focus-visible,[data-passive-open="1"]) { background: rgba(255,255,255,.14); }
.igs-exp-passive-tip {
  position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box;
  width: max-content; max-width: min(300px,calc(100vw - 24px)); padding: 10px 14px; overflow-wrap: anywhere;
  background: rgba(14, 16, 20, 0.92); backdrop-filter: blur(16px); border: none; border-radius: 8px;
  box-shadow: 0 12px 28px rgba(0,0,0,0.58); color: rgba(236,234,228,.78);
  font: 12px/1.55 ${IGS_UI_FONT_SANS}; letter-spacing: .03em; text-align: left;
}
.igs-exp-passive-tip strong { display: block; color: #eceae4; font-size: 13px; font-weight: 500; margin-bottom: 3px; }
.igs-exp-stamina { display: flex; width: 100%; gap: 8px; align-items: center; font: 10.5px Bahnschrift,sans-serif; color: rgba(236,234,228,.64); margin-top: 10px; }
.igs-exp-stamina i { flex: 1; height: 2px; background: linear-gradient(90deg,var(--fill) var(--pct),#ece6da1c var(--pct)); }
.igs-exp-command { min-height: 0; align-self: end; max-height: 100%; overflow: auto; padding-bottom: 16px; color: rgba(236,234,228,.64); }
.igs-exp-summary { display: grid; gap: 10px; padding-bottom: 12px; font-size: 12.5px; letter-spacing: .09em; }
.igs-exp-summary > div, .igs-exp-launch { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; }
.igs-exp-summary strong { color: #eceae4; font-weight: 500; font-size: 14px; }
.igs-exp-summary .igs-exp-chance { color: var(--cold); }
.igs-exp-away {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 8px;
  padding: 10px 12px; background: rgba(255,255,255,.045); backdrop-filter: blur(16px); border-radius: 8px;
  color: rgba(236,234,228,.74); font-size: 12px; letter-spacing: .02em; overflow-wrap: anywhere;
}
.igs-exp-away strong { font-weight: 500; color: var(--paper); }
.igs-exp-away span::before { content: '·'; margin-right: 8px; color: rgba(236,234,228,.38); }
.igs-exp-deputy { display: flex; flex: 1 0 100%; align-items: center; justify-content: space-between; padding-top: 6px; margin-top: 3px; box-shadow: inset 0 1px rgba(255,255,255,.06); }
.igs-exp-deputy select {
  color-scheme: dark; color: #eceae4; font: inherit; background: rgba(255,255,255,.06); border: 0;
  outline: none; max-width: 65%; padding: 4px 8px; border-radius: 5px; cursor: pointer;
}
.igs-exp-deputy select:focus-visible { box-shadow: inset 0 0 10px rgba(236,234,228,.18); }
.igs-exp-deputy option { color: #eceae4; background: #181b21; }
.igs-exp-launch { margin-top: 14px; }
.igs-exp-plan .igs-exp-launch button[data-primary="1"] { font: 500 clamp(21px,2vw,27px)/1.1 var(--song); letter-spacing: .18em; min-width: min(168px,55%); text-align: right; color: var(--paper); }
.igs-exp-plan button[data-primary="1"]::after { content: ''; display: block; height: 1px; margin-top: 9px; background: linear-gradient(270deg,#eceae498,#eceae43d 68%,transparent); }
.igs-exp-plan .igs-exp-links, .igs-exp-plan .igs-exp-actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: baseline; justify-content: flex-end; }
.igs-exp-links { margin-bottom: 14px; }
.igs-exp-plan details[open] { position: absolute; z-index: 4; bottom: 0; right: 0; width: min(620px,100%); max-height: 92%; overflow-y: auto; padding: 20px 32px 30px; background: #090c10f5; backdrop-filter: blur(22px); }
.igs-exp-plan details[open] summary { position: sticky; top: -20px; z-index: 2; color: var(--cold); background: #090c10; padding: 10px 0; }
.igs-exp-plan details[open] summary::after { content: '　收起'; }
.igs-exp-plan .igs-exp-card { display: grid; gap: 8px; padding: 12px 0; border-bottom: 1px solid #ece6da22; }
.igs-exp-plan .igs-exp-card-top { color: var(--paper); font: 16px var(--song); }
.igs-exp-plan .igs-exp-meta { font: 12px ${IGS_UI_FONT_SANS}; color: rgba(236,234,228,.64); }
.igs-exp-plan .igs-exp-btn { color: #eceae4; }
.igs-exp-plan .igs-exp-alert, .igs-exp-plan .igs-exp-notice, .igs-exp-plan .igs-exp-confirm { color: var(--paper); margin-bottom: 12px; }
@media (max-width: 860px), (max-height: 510px) {
  .igs-exp-plan { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(380px,1fr) auto; height: auto; min-height: 100%; }
  .igs-exp-lower, .igs-exp-command { min-width: 0; }
  .igs-exp-command { max-height: none; overflow: visible; overflow-wrap: anywhere; }
  .igs-exp-plan details[open] { position: static; order: -1; max-height: none; overflow: visible; padding: 0 12px; }
  .igs-exp-plan details[open] summary { position: static; }
  .igs-exp-people { flex: auto; overflow-x: auto; overflow-y: hidden; }
  .igs-exp-member .igs-exp-figure { min-height: 112px; }
  .igs-exp-plan :is(.igs-exp-ring-tab,.igs-exp-passive-chip,.igs-exp-command button,.igs-exp-deputy select) { min-width: 40px; min-height: 40px; }
  .igs-exp-figure small, .igs-exp-stamina { font-size: 11px; }
}
@media (max-width: 720px) {
  .igs-exp-plan { grid-template-rows: auto auto; }
  .igs-exp-plan .igs-exp-scene { display: flex; flex-direction: column; }
  .igs-exp-story { position: relative; inset: auto; width: auto; margin: 10px var(--gutter) 16px; overflow: visible; overflow-wrap: anywhere; }
  .igs-exp-sites { position: relative; inset: auto; order: -1; flex: 0 0 min(100vw,340px); padding: 0 12px; background: #111317c9; }
  .igs-exp-sites:has(.igs-exp-ring-tabs) { flex-basis: min(calc(100vw + 72px),412px); }
  .igs-exp-story .igs-exp-headline { font-size: 25px; }
  .igs-exp-story .igs-exp-blurb { margin: 10px 0; font-size: 12px; }
  .igs-exp-lower { display: flex; flex-direction: column; padding-bottom: 8px; gap: 10px; }
  .igs-exp-command { width: 100%; padding-bottom: 4px; }
  .igs-exp-summary { gap: 3px; padding-bottom: 4px; }
  .igs-exp-launch, .igs-exp-links { margin: 6px 0; }
  .igs-exp-person { font-size: 16px; }
}
`;

const PANEL_CSS = `
#${EXPEDITION_PANEL_ROOT_ID} {
  position: fixed; inset: 0; z-index: 2147483065; display: none; overflow-y: auto; background: #090c10;
}
#${EXPEDITION_PANEL_ROOT_ID}[data-open="1"] { display: block; }
#${EXPEDITION_PANEL_ROOT_ID} * { box-sizing: border-box; }
${EXPEDITION_PLAN_CSS}
`.trim();

export function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function describeInjuryTier(injuryPct) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(injuryPct) || 0)));
    if (pct <= 0) return { id: 'healthy', label: '', tone: 'good', pct: 0 };
    if (pct < 30) return { id: 'light', label: '轻伤', tone: 'warn', pct };
    if (pct < 60) return { id: 'moderate', label: '中伤', tone: 'warn', pct };
    if (pct < 85) return { id: 'severe', label: '重伤', tone: 'bad', pct };
    if (pct < 100) return { id: 'critical', label: '濒危', tone: 'bad', pct };
    return { id: 'fatal', label: '致命', tone: 'bad', pct: 100 };
}

export function resolveDestinationBgSpec(dest) {
    const bgKey = String(dest?.bgKey || '').trim();
    if (bgKey === 'bgAshHighway') return getDestinationBgSpec('highway', '');
    if (bgKey === 'bgSupermarket') return getDestinationBgSpec('market', '');
    if (bgKey === 'bgRustedOutpost') return getDestinationBgSpec('outpost', '');
    if (bgKey === 'bgClinic') return getDestinationBgSpec('clinic', '');
    if (bgKey === 'bgForestRuins') return getDestinationBgSpec('forest', '');
    if (bgKey === 'bgRaiderAmbush') return getDestinationBgSpec('depot', '');
    if (bgKey === 'bgColdNight') return getDestinationBgSpec('cold_bunker', '');
    return getDestinationBgSpec(dest?.id || '', dest?.name || '');
}

const DANGER_NAMES = ['低危', '中危', '高危', '极高危'];
function dangerLevel(danger) {
    return ['low', 'medium', 'high', 'extreme'].indexOf(danger) + 1 || Number(danger) || 1;
}

// 快速检定的强行突围采用小队最佳敏捷、疲劳修正及全队专精；仅预估该检定，不承诺整趟胜率。
function breakoutChance(preview, dest, party, getAbilityScore) {
    if (!dest || !party.length) return '—';
    let best = null;
    for (const member of party) {
        const score = member.id === 'lead' ? resolveProtagonistStatScore(preview, 'dex', getAbilityScore)
            : Number(getAbilityScore?.(member.id, 'dex')) || member.abilities?.dex || deriveDefaultAbilities(member.id, preview.startConfig?.seed).dex;
        const bonus = getSurvivorVitalTier({ ...member }).checkMod;
        if (!best || score + bonus * 2 > best.score + best.bonus * 2) best = { score, bonus };
    }
    const check = previewCampSkillCheck({ ...best, stat: 'dex', dc: 10 + 2 * dangerLevel(dest.danger), party });
    return `${check.chancePct}%`;
}

export function renderPassiveChips(member, { spotlight = false } = {}) {
    return resolveSurvivorSpecialties(member).map(({ name, bonusLabel }) => {
        const effect = bonusLabel || member.specialties?.find?.(s => s?.name === name)?.desc || '';
        return `<button type="button" class="igs-exp-passive-chip" data-exp-passive="1"${spotlight ? ' data-spotlight-specialty="1"' : ''} data-effect="${escapeHtml(effect)}" aria-label="${escapeHtml(effect ? `${name} · ${effect}` : name)}">${escapeHtml(name)}</button>`;
    }).join('');
}

// 只在气泡可见时监听视口事件。独立挂到文档根，避开卡片的滚动、滤镜和裁剪。
export function bindPassiveChips(root) {
    const doc = root.ownerDocument;
    const win = doc?.defaultView;
    let current, tip;

    function dismiss() {
        if (!current) return;
        current.removeAttribute('data-passive-open');
        tip.remove();
        tip = current = null;
        win.removeEventListener('click', outside, true);
        win.removeEventListener('keydown', escape, true);
        win.removeEventListener('resize', dismiss);
        win.removeEventListener('scroll', scroll, true);
    }
    function outside(event) {
        if (!current.contains(event.target)) dismiss();
    }
    function escape(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
    }
    function scroll(event) {
        if (event.target === doc || event.target.contains?.(current)) dismiss();
    }
    function show(chip) {
        if (current === chip) return;
        dismiss();
        current = chip;
        tip = doc.createElement('div');
        tip.className = 'igs-exp-passive-tip';
        tip.setAttribute('role', 'tooltip');
        const title = doc.createElement('strong');
        title.textContent = chip.textContent;
        tip.append(title, chip.dataset.effect);
        doc.documentElement.appendChild(tip);
        const anchor = chip.getBoundingClientRect();
        const { width, height } = tip.getBoundingClientRect();
        const left = anchor.left + (anchor.width - width) / 2;
        tip.style.left = `${Math.max(12, Math.min(left, win.innerWidth - width - 12))}px`;
        tip.style.top = `${anchor.top >= height + 20 ? anchor.top - height - 8 : anchor.bottom + 8}px`;
        win.addEventListener('click', outside, true);
        win.addEventListener('keydown', escape, true);
        win.addEventListener('resize', dismiss);
        win.addEventListener('scroll', scroll, true);
    }
    function preview(event) {
        const chip = event.target.closest?.('[data-exp-passive]');
        if (!chip || (event.type === 'focusin' && !chip.matches(':focus-visible'))) return;
        show(chip);
    }
    function leave(event) {
        if (current === event.target && !current.dataset.passiveOpen) dismiss();
    }
    function keydown(event) {
        if (!event.target.matches?.('.igs-exp-member') || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) event.target.click();
    }
    function click(event) {
        const chip = event.target.closest?.('[data-exp-passive]');
        if (!chip) return false;
        event.stopPropagation();
        if (chip.dataset.passiveOpen) dismiss();
        else {
            show(chip);
            chip.dataset.passiveOpen = '1';
        }
        return true;
    }
    const events = { mouseover: preview, focusin: preview, mouseout: leave, focusout: leave, keydown };
    for (const [type, fn] of Object.entries(events)) root.addEventListener(type, fn);
    return { click, dismiss, destroy() {
        dismiss();
        for (const [type, fn] of Object.entries(events)) root.removeEventListener(type, fn);
    } };
}

function renderMember(member, selected, away, portrait, action) {
    const vitals = getSurvivorVitalTier({ ...member });
    const injury = describeInjuryTier(member.injury);
    const role = member.roleTitle || member.occupation || '幸存者';
    return `<div role="button" tabindex="0" class="igs-exp-member" ${action} data-member-id="${escapeHtml(member.id)}"
        data-selected="${selected ? '1' : '0'}" aria-pressed="${selected}" aria-disabled="${away}">
      <span class="igs-exp-figure">${portrait ? `<img src="${escapeHtml(portrait)}" alt="" draggable="false">` : ''}
        <small>${away ? '探险中' : (selected ? '出征' : '留守')}</small>
      </span>
      <span class="igs-exp-person"><span class="igs-exp-name" title="${escapeHtml(member.name)}">${escapeHtml(member.name)}</span><span class="igs-exp-injury">${injury.pct >= 60 ? '重伤' : injury.pct ? '轻伤' : vitals.tier === 'collapsed' ? '力竭' : ''}</span></span>
      <span class="igs-exp-role" title="${escapeHtml(role)}">${member.id === 'lead' ? '队长 · ' : ''}${escapeHtml(role)}</span>
      <span class="igs-exp-skill">${renderPassiveChips(member)}</span>
      <span class="igs-exp-stamina" title="体力 ${vitals.stamina} · 精力 ${vitals.energy}"><i style="--pct:${vitals.stamina}%;--fill:${injury.pct || vitals.stamina < 40 ? '#d96b6b' : '#eceae4'}"></i>${vitals.stamina}</span>
    </div>`;
}

function renderSiteFacts(dest) {
    const level = dangerLevel(dest.danger);
    return `第${Number(dest.ring) || 1}环 · <span class="${level >= 3 ? 'igs-exp-risk' : ''}">${DANGER_NAMES[level - 1] || '极高危'}</span> · ${Number(dest.travelSlots) || 1}时段`;
}

function renderSiteStory(dest, config) {
    if (!dest) return '<div class="igs-exp-headline">暂无去处</div>';
    const traits = dest.traitDefs?.length ? dest.traitDefs : getRegionTraitDefs(dest.traitIds || []);
    const loot = Array.isArray(dest.lootTable) ? dest.lootTable.map((item) => item.resource) : Object.keys(dest.lootTable || {});
    const yields = [...new Set(loot)].map((id) => config.resources?.find((r) => r.id === id)?.name || id);
    const progress = Math.max(0, Math.min(100, Math.round(Number(dest.progress) || 0)));
    return `
      <h2 class="igs-exp-headline">${escapeHtml(dest.name)}</h2>
      <div class="igs-exp-facts">${renderSiteFacts(dest)}${dest.isQuestRescue ? ` · 限时搜救 · 剩 ${Number(dest.remainDays) || 1} 天` : ''}</div>
      <div class="igs-exp-blurb">${escapeHtml(dest.description || dest.desc || dest.summary || '')}
        ${dest.landmarks?.length ? `<br>地标：${escapeHtml(dest.landmarks.slice(0, 3).join(' · '))}` : ''}
        ${dest.rumor ? `<br>传闻：${escapeHtml(dest.rumor)}` : ''}
      </div>
      <div>预计物资　<strong>${escapeHtml(yields.join(' · ') || '尚待勘查')}</strong></div>
      <div class="igs-exp-features" data-exp-traits="${escapeHtml(dest.id)}">
        ${traits.map((t) => `<span class="igs-exp-trait-chip" data-trait-id="${escapeHtml(t.id)}" title="${escapeHtml(t.effectSummary || t.description)}">${escapeHtml(t.shortLabel || t.name)}</span>`).join('')}
        ${dest.firstExploreBonusAvailable && !dest.isQuestRescue ? '<span data-first-explore-bonus="1">首探富矿 ×1.4</span>' : ''}
        探索度 ${progress}% · ${progress >= 100 ? '已摸清' : (progress >= 50 ? '已获线索' : '待深入勘查')}
        <div class="igs-exp-progress-bar" data-exp-progress="${progress}" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100"><span class="igs-exp-progress-fill" style="width:${progress}%"></span></div>
      </div>`;
}

// 出发记录只做随身库存快照，实际消耗由战报统一扣减。
export function expeditionSupplies(camp, squad) {
    const count = squad.length;
    const limits = { food: count, water: count, medicine: 2, meds: 2, ammo: 6, bandage: 2, grenade: 2 };
    const supplies = {};
    for (const [key, max] of Object.entries(limits)) {
        const available = Math.floor(camp?.resources?.[key] || 0);
        if (available > 0) supplies[key] = Math.min(max, available);
    }
    for (const [key, amount] of Object.entries(camp?.tacticalBag || {})) {
        if (!Number.isInteger(amount) || amount <= 0 || Object.hasOwn(Object.prototype, key)) continue;
        const recipe = getCraftRecipe(key);
        if (recipe && !recipe.supplyKey) continue;
        const supplyKey = recipe?.supplyKey || key;
        supplies[supplyKey] = (supplies[supplyKey] || 0) + amount * (recipe?.supplyGrant || 1);
    }
    return supplies;
}

function deputyCandidates(state, squad) {
    if (!squad.includes('lead') || !state.camp || state.camp.established === false) return [];
    const away = activeSquadIds(state);
    if (away.has('lead')) return [];
    return Object.values(state.survivors?.byId || {}).filter(m => m?.status === 'member'
        && !squad.includes(m.id) && !away.has(m.id) && !isDetained(state.camp, m.id));
}

export function validExpeditionDeputy(state, squad, id) {
    return id && deputyCandidates(state, squad).some(m => m.id === id) ? id : null;
}

function renderAwayRisk(state, config, squad, selectedDeputyId) {
    if (!squad.includes('lead')) return '<div class="igs-exp-away" role="status">营长留守 · 秩序稳固</div>';
    const candidates = deputyCandidates(state, squad);
    const deputyId = candidates.some(m => m.id === selectedDeputyId) ? selectedDeputyId : null;
    const camp = { ...state.camp, intrigue: { ...state.camp.intrigue, deputyId } };
    const risk = evaluateAwayRisk({ ...state, camp }, config, { squad });
    const label = { low: '低', mid: '中', high: '高' }[risk.riskLevel];
    return `<div class="igs-exp-away" role="status">
        <strong>离营风险 ${label}</strong><span>留守 ${risk.stayingCount} 人</span><span>秩序 ${risk.orderDriftPerSlot}/段</span>
        <label class="igs-exp-deputy">留守代理<select data-exp-deputy aria-label="留守代理">
            <option value="">暂不指定</option>
            ${candidates.map(m => `<option value="${escapeHtml(m.id)}" ${m.id === deputyId ? 'selected' : ''}>${escapeHtml(m.name || m.id)}</option>`).join('')}
        </select></label>
    </div>`;
}

export function renderRegionFilters(unlockedRings, activeRing, action) {
    return `<div class="igs-exp-ring-tabs" data-exp-ring-tabs="1" role="group" aria-label="探索区域环级筛选">
        ${['all', 1, 2, 3].map(ring => {
            const unlocked = ring === 'all' || unlockedRings.includes(ring);
            const active = activeRing === ring;
            return `<button type="button" class="igs-exp-ring-tab" ${action} data-ring="${ring}"
                data-active="${active ? '1' : '0'}" aria-pressed="${active}" data-locked="${unlocked ? '0' : '1'}" ${unlocked ? '' : 'disabled'}>${ring === 'all' ? '全部' : RING_BUDGET_CONFIG[ring].label}</button>`;
        }).join('')}
    </div>`;
}

function renderRegionMap(destinations, selected, siteAction) {
    const coords = [];
    const pins = destinations.map(d => {
        const coord = computeRegionMapCoord(d, coords);
        coords.push(coord);
        const level = dangerLevel(d.danger);
        const label = `${d.name} · ${DANGER_NAMES[level - 1]} · ${Number(d.travelSlots) || 1}时段`;
        return `<button type="button" class="igs-exp-site" ${siteAction} data-dest-card="${escapeHtml(d.id)}" data-ring="${Number(d.ring) || 1}"
            style="--x:${coord.mapX}%;--y:${coord.mapY}%" data-danger="${escapeHtml(d.danger)}" data-risk="${level >= 3 ? 'high' : 'normal'}"
            data-quest-rescue="${d.isQuestRescue ? '1' : '0'}" aria-pressed="${d === selected}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
            <i aria-hidden="true"></i><span>${escapeHtml(d.name)}</span></button>`;
    }).join('');
    return `<div class="igs-exp-atlas"><div class="igs-exp-map" role="group" aria-label="废土探索地图">
        ${[20, 33, 44].map((radius, index) => `<span class="igs-exp-orbit" style="--inset:${50 - radius}%" aria-hidden="true" title="${RING_BUDGET_CONFIG[index + 1].label}"></span>`).join('')}
        <span class="igs-exp-base">据点</span>${pins}
    </div></div>`;
}

export function renderExpeditionPlan({
    view, destinations, destinationId, selectedIds, selectedDeputyId = null, getPortrait, getAbilityScore, bgImgSrcAttrs,
    memberAction, siteAction, backAction, renderDispatch, status, links, filters = '', discovery = '', notice = '', travelTime,
    spirePlanning = view?.spirePlanning,
}) {
    const preview = view?.preview || {};
    const running = spirePlanning && preview.expeditions?.byId && activeSpire(preview);
    if (running) {
        return `<section class="igs-exp-plan"><div class="igs-exp-scene">
          <div class="igs-exp-landscape"><img ${bgImgSrcAttrs(resolveDestinationBgSpec({ id: running.destId, name: running.destName }).url)} alt=""></div>
          <div class="igs-exp-story"><h2 class="igs-exp-headline">${escapeHtml(running.destName)}</h2>${running.currentFloor} / 10</div>
        </div><div class="igs-exp-lower"><div></div><div class="igs-exp-command">${notice}<div class="igs-exp-launch">
          <button type="button" ${backAction}>返回营地</button>
          <button type="button" data-primary="1" data-camp-action="command-expedition" data-exp-action="resume-spire" data-exp-id="${escapeHtml(running.expId)}">继续推进</button>
        </div></div></div></section>`;
    }
    const clock = preview.clock || {};
    const surveyUrl = getRegionSurveyMapUrl(preview.camp?.initialTerrain?.terrainId || preview.camp?.terrainId);
    const dest = destinations.find((d) => d.id === destinationId) || destinations[0];
    const out = activeSquadIds(preview);
    const members = Object.values(preview.survivors?.byId || {}).filter(s => s?.status === 'member' && !isDetained(preview.camp, s.id));
    const party = members.filter((m) => selectedIds.includes(m.id) && !out.has(m.id));
    const squad = party.map(m => m.id);
    const carry = spirePlanning && squad.includes('lead') ? computeExpeditionCarryState(preview, {
        squad, broughtSupplies: expeditionSupplies(preview.camp, squad),
    }) : null;

    const landscape = destinations.map((d) => {
        const bg = resolveDestinationBgSpec(d);
        return `<img class="igs-camp-dest-img" ${bgImgSrcAttrs(bg.url)} ${d === dest ? '' : 'hidden'} alt="" style="object-position:${escapeHtml(bg.focalPos)}" decoding="async" draggable="false">`;
    }).join('');
    const phase = TIME_SLOTS[clock.slotIndex ?? clock.slot] || clock.slotName || '';
    return `<section class="igs-exp-plan" aria-label="外出探索">
      <div class="igs-exp-scene">
        <div class="igs-exp-landscape" style="background-color: #1a1d22; background-image: linear-gradient(135deg, #22262e 0%, #15181e 100%)">${landscape}</div>
        <div class="igs-exp-story" aria-live="polite">
          <div class="igs-exp-kicker">${escapeHtml(phase)}探索规划 · DAY ${String(Number(clock.day) || 1).padStart(2, '0')}</div>
          ${renderSiteStory(dest, view?.config)}
        </div>
        <div class="igs-exp-sites" style="--igs-region-survey-bg: url(&quot;${escapeHtml(surveyUrl)}&quot;)">${filters}${renderRegionMap(destinations, dest, siteAction)}${discovery}</div>
      </div>
      <div class="igs-exp-lower">
        <div class="igs-exp-formation">
          <div class="igs-exp-kicker">出征小队<span>已编入 ${party.length} / ${members.filter((m) => !out.has(m.id)).length}</span></div>
          <div class="igs-exp-people" data-camp-squad-bar>${members.map((m) => renderMember(m, party.includes(m), out.has(m.id), getPortrait(m), memberAction)).join('')}</div>
        </div>
        <div class="igs-exp-command">
          ${notice}<div class="igs-exp-links">${links}</div>
          <div class="igs-exp-summary">
            ${carry ? `<div>带入负重<strong style="color:${carry.overloaded ? '#d96b6b' : '#eceae4'}">${carry.usedKg} / ${carry.capacityKg} kg</strong></div>` : ''}
            ${carry ? '' : `<div>突围把握<strong class="igs-exp-chance">${breakoutChance(preview, dest, party, getAbilityScore)}</strong></div>`}
            <div>消耗时段<strong>${dest ? escapeHtml(travelTime(dest)) : '—'}</strong></div>
            <div>小队状态<strong>${status}</strong></div>
          </div>
          ${preview.camp && preview.camp.established !== false ? renderAwayRisk(preview, view.config, squad, selectedDeputyId) : ''}
          <div class="igs-exp-launch"><button type="button" ${backAction}>返回营地</button>${dest ? renderDispatch(dest) : ''}</div>
        </div>
      </div>
    </section>`;
}

export function createExpeditionPanel({
    global = globalThis.window || globalThis,
    replayCampWithDrafts = null,
    turnComposer = null,
    draftsStore = null,
    explorationStatus = null,
    getExpeditionRuntime = null,
    segmentRunner = null,
    onSubmitBackgroundExpeditionTurn = null,
    getProtagonistBusyLock = null,
    onRetryBackgroundExpeditionTurn = null,
    onFallbackSettleExpedition = null,
    onOpenReader = null,
    onStartLocalCombat = null,
    onEnterSpire = null,
} = {}) {
    let root = null;
    let passives;
    let isOpen = false;
    let destroyed = false;
    let lastView = null;
    let dispatchSeq = 0;
    let destinationId = null;
    let activeRing = 'all';
    let selectedIds = ['lead'];
    let selectedDeputyId = null;
    let offPill = null;
    let pendingRetreatExpId = null;
    let actionNotice = '';
    let actionBusy = false;

    function doc() {
        try { return global && global.document ? global.document : null; } catch { return null; }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(EXPEDITION_PANEL_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = EXPEDITION_PANEL_STYLE_ID;
            st.textContent = PANEL_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = EXPEDITION_PANEL_ROOT_ID;
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            root.addEventListener('change', handleDeputyChange);
            passives = bindPassiveChips(root);
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function handleDeputyChange(event) {
        if (!event.target.matches('[data-exp-deputy]')) return;
        selectedDeputyId = event.target.value || null;
        render();
        root.querySelector('[data-exp-deputy]')?.focus({ preventScroll: true });
    }

    async function enterSpire(params) {
        const result = await onEnterSpire(params);
        if (result?.ok === false) actionNotice = result.message || '暂时无法进入尖塔';
        // bootstrap 在地图就绪后统一关闭来源；独立面板的回调可能只负责打开地图。
        else if (isOpen) close();
        return result;
    }

    async function withTransition(btn, label, run) {
        if (actionBusy) return { ok: false, reason: 'dispatch-unavailable' };
        actionBusy = true;
        actionNotice = '';
        if (btn) btn.disabled = true;
        const layer = isOpen && mountEventTransition(root, label);
        try {
            return await run();
        } catch {
            actionNotice = '暂时失去联络，请稍后重试';
            return { ok: false, message: actionNotice };
        } finally {
            actionBusy = false;
            if (btn) btn.disabled = false;
            if (layer) layer.remove();
            if (isOpen) render();
        }
    }

    async function dispatchExpedition(destId, { mode = 'led', squad = [] } = {}, btn = null) {
        if (!lastView || !lastView.ok) return { ok: false, reason: 'view-not-ready' };
        const dest = resolveDestinationById(lastView.preview, lastView.config, destId);
        if (!dest) return { ok: false, reason: 'destination-not-found' };

        const expId = `exp_${Date.now().toString(36)}_${++dispatchSeq}`;
        const departing = mode === 'delegated' ? squad : ['lead', ...squad];
        const op = {
            v: 1,
            op: 'expedition-depart',
            expId,
            leader: mode === 'delegated' ? (squad[0] || 'm2') : 'lead',
            squad: departing,
            deputyId: mode === 'led' ? validExpeditionDeputy(lastView.preview, departing, selectedDeputyId) : null,
            destId,
        };

        if (mode === 'delegated') {
            // 小队代行走纯程序草稿队列，不占酒馆零层正文
            if (!draftsStore || !lastView.scope) return { ok: false, reason: 'drafts-unavailable' };
            const res = await draftsStore.enqueueOp(lastView.scope, op, { source: 'expedition-panel' });
            await refresh();
            return res;
        }

        // 主角亲征：先检查主角锁（营地事件进行中 / 待继续观看 / 失败待处理 / 设施使用中一律禁止亲征）
        if (typeof getProtagonistBusyLock === 'function') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                actionNotice = '主角正在忙，无法进行探索';
                render();
                return { ok: false, reason: 'protagonist-locked', lock: busyLock, message: actionNotice };
            }
        }

        if (onEnterSpire) {
            if (!lastView.scope || !draftsStore) return { ok: false, reason: 'dispatch-unavailable' };
            const scope = lastView.scope;
            return withTransition(btn, '小队集结中…', async () => {
                op.spire = true;
                op.carriedSupplies = expeditionSupplies(lastView.preview.camp, op.squad);
                const enqueued = await draftsStore.enqueueOp(scope, op, { source: 'expedition-panel' });
                if (!enqueued.ok) {
                    actionNotice = enqueued.message || '小队未能出发';
                    return enqueued;
                }
                const view = await refresh();
                const rejected = view?.pendingRejected?.find(r => r.op?.expId === expId);
                if (rejected || !view?.ok) {
                    if (enqueued.id) await draftsStore.removeOp(scope, enqueued.id);
                    actionNotice = rejected?.message || '小队未能出发';
                    return { ok: false, reason: rejected?.reason || 'replay-unavailable' };
                }
                return await enterSpire({ expId, destId, squad: op.squad }) ?? enqueued;
            });
        }
        const enqueued = await draftsStore.enqueueOp(lastView.scope, op, { source: 'expedition-panel' });
        if (!enqueued.ok) return enqueued;
        selectedDeputyId = null;
        await refresh();
        const run = onSubmitBackgroundExpeditionTurn({ expId, departure: true });
        await refresh();
        const result = await run;
        await refresh();
        return result;
    }

    async function finishAction() {
        try {
            await refresh();
        } finally {
            actionBusy = false;
            if (isOpen) render();
        }
    }

    async function handleClick(event) {
        if (passives.click(event)) return;
        const btn = event.target?.closest?.('[data-exp-action]');
        if (!btn) {
            if (event.target === root) close();
            return;
        }
        const action = btn.getAttribute('data-exp-action');
        if (action === 'resume-spire' && onEnterSpire) {
            return withTransition(btn, '正在进入尖塔…', () => {
                const { expId, destId, squad } = activeSpire(lastView.preview);
                return enterSpire({ expId, destId, squad });
            });
        }
        if (action === 'close') {
            close();
            return;
        }
        if (action === 'read-body') {
            return withTransition(btn, '正在载入剧情…', async () => {
                const res = await onOpenReader?.(btn.getAttribute('data-exp-id'));
                if (res?.ok === false) actionNotice = res.message || '暂无战报';
                else if (isOpen) close();
            });
        }
        if (action === 'retry-turn') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            actionNotice = '呼叫小队…';
            render();
            try {
                const res = typeof onRetryBackgroundExpeditionTurn === 'function'
                    ? await onRetryBackgroundExpeditionTurn(expId)
                    : { ok: false, reason: 'retry-handler-unavailable' };
                actionNotice = res && res.ok !== false
                    ? '已恢复联络'
                    : '小队失联';
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'fallback-settle' || action === 'fast-forward-return') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            actionNotice = '小队返程中…';
            render();
            try {
                let res;
                if (typeof onFallbackSettleExpedition === 'function') {
                    res = await onFallbackSettleExpedition(expId);
                } else if (draftsStore && lastView?.scope) {
                    res = await draftsStore.enqueueOp(lastView.scope, {
                        v: 1,
                        op: 'expedition-return',
                        expId,
                        outcome: 'returned',
                        summary: '小队安全返营。',
                    }, { source: 'expedition-panel' });
                } else {
                    res = { ok: false, reason: 'fallback-settle-unavailable' };
                }
                pendingRetreatExpId = null;
                actionNotice = res && res.ok !== false
                    ? '小队安全返营'
                    : '归途受阻';
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'retreat-request') {
            const expId = btn.getAttribute('data-exp-id');
            pendingRetreatExpId = expId || null;
            actionNotice = '';
            render();
            return;
        }
        if (action === 'retreat-cancel') {
            pendingRetreatExpId = null;
            render();
            return;
        }
        if (action === 'retreat-confirm') {
            const expId = btn.getAttribute('data-exp-id');
            if (!expId || actionBusy) return;
            actionBusy = true;
            try {
                if (segmentRunner?.getState(expId)) {
                    const res = await onFallbackSettleExpedition(expId);
                    actionNotice = res.ok ? '小队已撤离返营。' : res.message;
                } else if (!draftsStore || !lastView?.scope) {
                    actionNotice = '小队失联';
                } else {
                    const res = await draftsStore.enqueueOp(lastView.scope, {
                        v: 1,
                        op: 'expedition-return',
                        expId,
                        outcome: 'retreated',
                        summary: '中途紧急撤回营地',
                    }, { source: 'expedition-panel-retreat' });
                    actionNotice = res && res.ok !== false
                        ? '紧急撤回 · 士气 -3'
                        : '归途受阻';
                }
                pendingRetreatExpId = null;
            } finally {
                await finishAction();
            }
            return;
        }
        if (action === 'filter-ring') {
            activeRing = Number(btn.getAttribute('data-ring')) || 'all';
            render();
            root?.querySelector?.('.igs-exp-ring-tab[aria-pressed="true"]')?.focus?.({ preventScroll: true });
            return;
        }
        if (action === 'select-site') {
            destinationId = btn.getAttribute('data-dest-card');
            render();
            root?.querySelector?.('.igs-exp-site[aria-pressed="true"]')?.focus?.({ preventScroll: true });
            return;
        }
        if (action === 'toggle-member') {
            if (btn.getAttribute('aria-disabled') === 'true') return;
            const id = btn.getAttribute('data-member-id');
            selectedIds = selectedIds.includes(id) ? selectedIds.filter((m) => m !== id) : [...selectedIds, id];
            render();
            return;
        }
        if (action === 'depart-led' || action === 'depart-delegated') {
            const destId = btn.getAttribute('data-dest-id');
            const out = activeSquadIds(lastView.preview);
            const available = Object.values(lastView.preview.survivors?.byId || {})
                .filter(m => m.status === 'member' && m.id !== 'lead' && !out.has(m.id) && !isDetained(lastView.preview.camp, m.id));
            const squad = selectedIds.filter((id) => available.some((m) => m.id === id));
            if (action === 'depart-delegated' && !squad.length) {
                if (!available.length) {
                    actionNotice = '暂无可代行的在营队员';
                    render();
                    return;
                }
                squad.push(available[0].id);
            }
            void dispatchExpedition(destId, { mode: action === 'depart-led' ? 'led' : 'delegated', squad }, btn);
            return;
        }
        if (action === 'start-combat') {
            const expId = btn.getAttribute('data-exp-id');
            const exp = lastView?.preview?.expeditions?.byId?.[expId];
            if (exp?.pendingEncounter && typeof onStartLocalCombat === 'function') {
                await onStartLocalCombat({
                    ...exp.pendingEncounter,
                    kind: 'expedition',
                    expId: exp.expId,
                    squad: Array.isArray(exp.squad) ? exp.squad : ['lead'],
                    destName: exp.destName || '',
                });
            }
        }
    }

    function render() {
        passives?.dismiss();
        const el = ensureMounted();
        if (!el) return;
        const pillState = explorationStatus?.getState?.() || { phase: 'idle', label: '空闲' };
        const isExploring = pillState.phase === 'exploring' || Boolean(turnComposer?.isSubmitting?.());
        const phase = isExploring ? 'exploring' : pillState.phase;
        const bannerText = phase === 'exploring'
            ? '探险进行中'
            : (phase === 'ready-unread' ? '探险归来 · 查看战报' : '待命');

        const hasRegionsState = Boolean(lastView?.preview && typeof lastView.preview === 'object' && lastView.preview.regions && typeof lastView.preview.regions === 'object');
        const allDestinations = lastView?.ok
            ? getAvailableDestinations(lastView.preview, lastView.config, { includeAllStatic: !hasRegionsState })
            : [];
        const unlocked = getUnlockedRegionRings(lastView?.preview);
        if (!unlocked.includes(activeRing)) activeRing = 'all';
        const destinations = allDestinations.filter(d => activeRing === 'all' || d.ring === activeRing);
        const activeExps = Object.values(lastView?.preview?.expeditions?.byId || {}).filter((e) => e.status === 'active');

        const activeCards = activeExps.map((exp) => {
            const runtime = typeof getExpeditionRuntime === 'function' ? getExpeditionRuntime(exp.expId) : null;
            const isFailed = runtime?.status === 'failed';
            const isSubmitting = runtime?.status === 'submitting';
            const confirmingRetreat = pendingRetreatExpId === exp.expId;
            return `
          <div class="igs-exp-card" data-active-exp="${escapeHtml(exp.expId)}">
            <div class="igs-exp-card-top">
              <span>${escapeHtml(exp.destName)}（${exp.mode === 'led' ? '营长亲征' : '小队代行'}）</span>
              <span class="igs-exp-meta">${exp.currentNodeIndex + 1}/${exp.nodes.length}${isSubmitting ? ' · 行进中' : ''}</span>
            </div>
            <div class="igs-exp-meta">队员：${escapeHtml(exp.squad.map(id => lastView.preview.survivors?.byId?.[id]?.name || '幸存者').join('、'))}</div>
            ${isFailed ? `
              <div class="igs-exp-alert" data-exp-error="${escapeHtml(exp.expId)}">
                小队失联
              </div>
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="retry-turn" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>重新联络</button>
                <button type="button" class="igs-exp-btn" data-exp-action="fallback-settle" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>收队返营</button>
              </div>
            ` : ''}
            ${exp.pendingEncounter ? `
              <div class="igs-exp-actions">
                <button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="start-combat" data-exp-id="${escapeHtml(exp.expId)}">遇敌开战 · ${escapeHtml(exp.pendingEncounter.enemyName)}</button>
              </div>
            ` : ''}
            ${exp.mode === 'led' ? `
              <div class="igs-exp-actions">
                ${!isFailed ? `<button type="button" class="igs-exp-btn" data-primary="1" data-exp-action="fast-forward-return" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>收队返营</button>` : ''}
                <button type="button" class="igs-exp-btn" data-exp-action="read-body" data-exp-id="${escapeHtml(exp.expId)}" ${isSubmitting ? 'disabled' : ''}>${runtime?.status === 'ready' ? '前往' : '调阅现场'}</button>
                ${!confirmingRetreat ? `<button type="button" class="igs-exp-btn" data-danger="1" data-exp-action="retreat-request" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>紧急撤回</button>` : ''}
              </div>
            ` : ''}
            ${confirmingRetreat ? `
              <div class="igs-exp-confirm" data-retreat-confirm-box="${escapeHtml(exp.expId)}">
                <div>${escapeHtml(exp.destName)} · 士气 -3 · 消耗体能与精力</div>
                <div class="igs-exp-actions">
                  <button type="button" class="igs-exp-btn" data-danger="1" data-exp-action="retreat-confirm" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>确认撤回</button>
                  <button type="button" class="igs-exp-btn" data-exp-action="retreat-cancel" data-exp-id="${escapeHtml(exp.expId)}" ${actionBusy ? 'disabled' : ''}>取消</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
        }).join('');

        const leadBusyLock = typeof getProtagonistBusyLock === 'function'
            ? getProtagonistBusyLock(lastView?.preview)
            : null;
        const leadAway = isProtagonistAway(lastView?.preview);
        const led = selectedIds.includes('lead') && !leadAway;
        const blocked = isExploring || Boolean(leadBusyLock) || leadAway;
        const active = destinations.find((d) => d.id === destinationId) || destinations[0];
        const delegated = active ? `<button type="button" data-exp-action="depart-delegated" data-dest-id="${escapeHtml(active.id)}" ${led ? '' : 'data-primary="1"'}>小队代行</button>` : '';
        const reportsOpen = el.querySelector?.('[data-exp-reports]')?.open ?? true;
        const links = `
          <button type="button" data-exp-action="read-body">${phase === 'ready-unread' ? '查看战报' : '调阅正文'}</button>
          ${activeCards ? `<details data-exp-reports ${reportsOpen ? 'open' : ''}><summary>进行中探险 · ${activeExps.length}</summary>${activeCards}</details>` : ''}
          ${led ? delegated : ''}`;
        selectedDeputyId = validExpeditionDeputy(lastView.preview, selectedIds, selectedDeputyId);
        el.innerHTML = renderExpeditionPlan({
            view: lastView, destinations, destinationId, selectedIds, selectedDeputyId, links,
            filters: renderRegionFilters(unlocked, activeRing, 'data-exp-action="filter-ring"'),
            spirePlanning: Boolean(onEnterSpire),
            getPortrait: (m) => global.__IGS_SURVIVAL_SPRITE_RESOLVE__?.(m.name || m.id, '平和', { survivor: m })?.url || m.portraitUrl,
            bgImgSrcAttrs: (url) => `src="${escapeHtml(url)}"`,
            siteAction: 'data-exp-action="select-site"', memberAction: 'data-exp-action="toggle-member"', backAction: 'data-exp-action="close"',
            travelTime: (d) => `${Number(d.travelSlots) || 1} 时段`,
            status: `<span class="igs-exp-status-banner" data-phase="${escapeHtml(phase)}" ${phase === 'ready-unread' ? 'data-exp-action="read-body"' : ''}>${escapeHtml(bannerText)}</span>`,
            notice: actionNotice ? `<div class="igs-exp-notice" data-exp-notice="1">${escapeHtml(actionNotice)}</div>` : '',
            renderDispatch: (d) => led ? `<button type="button" data-primary="1" data-exp-action="depart-led" data-dest-id="${escapeHtml(d.id)}" ${blocked ? 'disabled' : ''}${leadBusyLock ? ` title="${escapeHtml(leadBusyLock.message || '主角忙碌中')}"` : ''}>${leadBusyLock ? '主角忙碌中' : '率队出发'}</button>` : delegated,
        });
    }

    async function refresh(opts = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (typeof replayCampWithDrafts === 'function') {
            const view = await replayCampWithDrafts(opts);
            if (lastView?.scope?.sessionId !== view?.scope?.sessionId || lastView?.scope?.branchId !== view?.scope?.branchId) selectedDeputyId = null;
            lastView = view;
        }
        if (isOpen && !actionBusy) render();
        return lastView;
    }

    async function open(opts = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        isOpen = true;
        el.setAttribute('data-open', '1');
        return refresh(opts);
    }

    function close() {
        selectedDeputyId = null;
        passives?.dismiss();
        isOpen = false;
        if (root) root.setAttribute('data-open', '0');
        return { ok: true };
    }

    if (explorationStatus && typeof explorationStatus.subscribe === 'function') {
        offPill = explorationStatus.subscribe(() => {
            if (isOpen && !destroyed && !actionBusy) render();
        });
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (typeof offPill === 'function') { try { offPill(); } catch { /* ignore */ } }
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('change', handleDeputyChange);
            passives.destroy();
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        refresh,
        dispatchExpedition,
        destroy,
    };
}
