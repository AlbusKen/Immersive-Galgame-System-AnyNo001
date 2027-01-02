import { TIME_SLOTS } from '../../survival/clock.js';
import { activeSpire, resolveDestinationById } from '../../survival/expedition-planner.js';
import { tacticalHp } from '../../survival/survivor-engine.js';
import { checkSpireLoad, spireWeight, SPIRE_LOAD_LIMIT, computeExpeditionCarryState, computeExtractionAmbushChance, isSpireDowned } from '../../survival/spire-map-engine.js';
import { spireRoomEvent } from '../../survival/spire-events.js';
import { getSkillStatLabel } from '../../survival/camp-skill-check.js';
import { spireBagItem } from '../../survival/survival-combat-rewards.js';
import { localizeCombatCardName, localizeCombatText } from '../igs-ui/combat-terminology.js';
import { CARD_TYPE_LABELS, cardArtSvg, cardMoodArtUrl, describeEffects, describeKeywords, describeTrigger } from '../igs-ui/combat-card-art.js';
import { inventoryIconKey, RECORD_ICONS } from '../igs-ui/record-icons.js';
import { getSpireRoomSceneBgUrl, getSpireMapBgUrl } from './camp-panel-icons.js';
import { describeInjuryTier, escapeHtml as esc, resolveDestinationBgSpec } from './expedition-panel.js';

export const SPIRE_PANEL_STYLE_ID = 'igs-survival-spire-panel-style';
const ROOT = 'igs-survival-spire-panel';
const CSS = `
#${ROOT} {
  --ivory:#eceae4; --bone:rgba(236,234,228,.92); --mist:rgba(236,234,228,.64); --rust:#d96b6b;
  --song:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;
  --gutter:clamp(16px,3.33vw,64px); --hair:linear-gradient(90deg,#eceae433,#eceae414 34%,#eceae43d 50%,#eceae414 66%,#eceae433);
  position:fixed; inset:0; z-index:2147483067; display:none; overflow:hidden; isolation:isolate;
  color:var(--ivory); background:#080b0f; text-shadow:0 2px 14px #000; letter-spacing:.9px;
  font:12.5px/1.45 "Noto Sans SC","Microsoft YaHei UI",sans-serif; font-variant-numeric:tabular-nums;
  grid-template-columns:19.64% minmax(0,1fr) 22%; grid-template-rows:auto minmax(0,1fr);
  padding:0 var(--gutter); color-scheme:dark;
}
#${ROOT}[data-open="1"] {display:grid}
#${ROOT} * {box-sizing:border-box; margin:0; padding:0; min-width:0}
#${ROOT} ::-webkit-scrollbar {width:4px; height:4px}
#${ROOT} ::-webkit-scrollbar-track {background:transparent}
#${ROOT} ::-webkit-scrollbar-thumb {background:#eceae438; border-radius:4px}
@supports not selector(::-webkit-scrollbar) {
  #${ROOT} * {scrollbar-width:thin; scrollbar-color:#eceae438 transparent}
}
#${ROOT} button {appearance:none; border:none; box-shadow:none; background:none; text-shadow:inherit; color:inherit; font:14px/1.4 var(--song); letter-spacing:2px; cursor:pointer}
#${ROOT} button:disabled {cursor:default}
#${ROOT}[aria-busy="true"] button {opacity:.45; cursor:progress}
#${ROOT} button:enabled:hover, #${ROOT} button:focus-visible {color:var(--ivory); text-shadow:0 0 12px #eceae4aa}
#${ROOT} button:focus-visible {outline:none; filter:drop-shadow(0 0 4px #eceae478)}
#${ROOT} .scene {position:absolute; inset:0; z-index:-2; width:100%; height:100%; object-fit:cover; object-position:50% 42%; filter:saturate(.22) contrast(1.14) brightness(.50); transform:scale(1.02)}
#${ROOT}::before {content:''; position:absolute; inset:0; z-index:-1; background:
  radial-gradient(1.5px at 29% 22%,#eceae455,transparent),radial-gradient(1.5px at 44% 38%,#eceae455,transparent),radial-gradient(1.5px at 72% 54%,#eceae455,transparent),
  linear-gradient(180deg,#070a0eeb,#080b1085 14%,#090d1275 52%,#080b0fc7 84%,#070a0ef5),
  linear-gradient(90deg,#070a0ee6,#080b0f8f 24%,#080b0f57 50%,#080b0f8f 76%,#070a0eeb)}
#${ROOT} .top {grid-column:1/-1; display:grid; grid-template-columns:1fr auto 1fr; gap:12px; align-items:center; min-height:72px; background:var(--hair) bottom/100% 1px no-repeat; color:var(--mist)}
#${ROOT} .location {font:500 21px var(--song); color:var(--ivory); letter-spacing:3px; margin-right:16px}
#${ROOT} .radio {text-align:center; max-width:46vw; padding:6px 0}
#${ROOT} .radio .alert::before {content:''; display:inline-block; width:4px; height:4px; margin:0 8px 3px; border-radius:50%; background:#d46960; box-shadow:0 0 8px #d46960cc}
#${ROOT} .alert, #${ROOT} .hurt .health {color:var(--rust)}
#${ROOT} .gold {color:var(--ivory)}
#${ROOT} .back {justify-self:end; color:rgba(236,234,228,.64); padding:8px 0; margin-right:calc(154px + env(safe-area-inset-right) - var(--gutter)); white-space:nowrap}
#${ROOT} .team, #${ROOT} .right {overflow:auto; margin:30px 0 38px; display:flex; flex-direction:column; gap:20px}
#${ROOT} .kicker {color:var(--mist); font-size:11px; letter-spacing:3px; display:flex; justify-content:space-between}
#${ROOT} .members {display:grid; gap:20px}
#${ROOT} .member {display:flex; align-items:center; gap:14px}
#${ROOT} .portrait {position:relative; flex:none; width:58px; height:76px; overflow:hidden; mask-image:linear-gradient(#000 68%,transparent); background:radial-gradient(ellipse,#eceae417,transparent 75%)}
#${ROOT} .portrait img {position:absolute; width:98px; max-width:none; left:50%; transform:translateX(-50%); top:-5px; filter:contrast(1.04) saturate(.9)}
#${ROOT} .hurt img {filter:contrast(1.06) saturate(.74)}
#${ROOT} .vitals {flex:1; color:var(--mist); font-size:11px}
#${ROOT} .vitals > div {display:flex; justify-content:space-between; align-items:baseline; gap:3px}
#${ROOT} .name {font:500 16.5px var(--song); color:var(--ivory); letter-spacing:2px}
#${ROOT} .vitals .meter {font-size:10.5px; margin:6px 0 3px}
#${ROOT} .track {display:block; background:#eceae41f; height:2px}
#${ROOT} .track i {display:block; height:100%; background:linear-gradient(90deg,#eceae49e,#eceae4eb)}
#${ROOT} .hurt .track i, #${ROOT} .over .track i {background:linear-gradient(90deg,#ba584eb8,#d87066f2)}
#${ROOT} .track.sta i {background:linear-gradient(90deg,#eceae494,#eceae4e0)}
#${ROOT} .load {margin-top:auto; padding-top:18px; color:var(--bone); background:linear-gradient(90deg,#eceae433,transparent) top/100% 1px no-repeat}
#${ROOT} .load .track {margin:8px 0 16px}
#${ROOT} .load.over {color:var(--rust)}
#${ROOT} .pack {display:grid; gap:8px; color:#eceae4c2; overflow-wrap:anywhere}
#${ROOT} .pack button {display:flex; justify-content:space-between; text-align:left; font:inherit; letter-spacing:.9px; gap:6px; padding:2px 0}
#${ROOT} .pack small {white-space:nowrap; color:var(--mist); font:12px var(--song)}
#${ROOT} .pack button:hover small {color:var(--ivory)}
#${ROOT} .map {position:relative; overflow:auto; overscroll-behavior:contain; margin:0 1.4vw; container-type:inline-size}
#${ROOT} .sky {height:100%; min-height:660px; position:relative; margin-left:12px}
#${ROOT} .paths {position:absolute; inset:0; width:100%; height:100%; pointer-events:none}
#${ROOT} .ruler {position:absolute; left:0; transform:translateY(-50%); font:11px Bahnschrift,monospace; color:#eceae461}
#${ROOT} .mark {color:#eceae499}
#${ROOT} .star {position:absolute; width:42px; height:42px; transform:translate(-50%,-50%); display:grid; place-items:center; color:#eceae4bf; font:12.5px sans-serif; letter-spacing:1.1px; white-space:nowrap}
#${ROOT} .dot {position:relative; width:16px; height:16px; border:1px solid #eceae47a; border-radius:50%; background:#0a0e13; color:#eceae499; display:grid; place-items:center}
#${ROOT} .dot::after {content:''; width:4px; height:4px; border-radius:50%; background:currentColor}
#${ROOT} .label {position:absolute; left:calc(50% + 15px); text-align:left; line-height:1.2; text-shadow:0 2px 14px #000,0 0 6px #080b0f}
#${ROOT} .west .label {left:auto; right:calc(50% + 15px); text-align:right}
#${ROOT} .label small {color:#eceae48f; font:11px sans-serif; letter-spacing:.9px}
#${ROOT} .label small::before {content:' · '; opacity:.45}
#${ROOT} .elite .dot, #${ROOT} .elite small {color:#de8c84cc; border-color:#de8c8488}
#${ROOT} .skipped {opacity:.32; font-size:11.5px}
#${ROOT} .past {color:#eceae4ad}
#${ROOT} .past .dot {color:#eceae4aa; border-color:currentColor}
#${ROOT} .next {font:500 15px var(--song); letter-spacing:1.6px; color:#eceae4}
#${ROOT} .next small {color:var(--bone)}
#${ROOT} .next .dot {color:var(--bone); border-color:currentColor; box-shadow:0 0 14px #eceae455}
#${ROOT} .chosen {font:500 17px var(--song); letter-spacing:2px; color:var(--ivory); z-index:1}
#${ROOT} .chosen small {color:var(--ivory); font-size:12px}
#${ROOT} .chosen .dot, #${ROOT} .landmark .dot {width:21px; height:21px; color:var(--ivory); border-color:currentColor; box-shadow:0 0 24px 6px #eceae433}
#${ROOT} .chosen .dot::before, #${ROOT} .landmark .dot::before {content:''; position:absolute; inset:-7px; box-shadow:0 0 12px #eceae455; border-radius:inherit}
#${ROOT} .chosen .dot::after, #${ROOT} .landmark .dot::after {width:7px; height:7px; box-shadow:0 0 10px var(--ivory)}
#${ROOT} .chosen.west .label {right:calc(50% + 24px)}
#${ROOT} .chosen:not(.west) .label {left:calc(50% + 24px)}
#${ROOT} .landmark .dot {transform:rotate(45deg); border-radius:1px; width:24px; height:24px}
#${ROOT} .star.landmark .label {left:calc(50% + 40px); color:#eceae4; font:500 18px var(--song); letter-spacing:2.6px}
#${ROOT} .landmark::before {content:''; position:absolute; inset:-10px; border-radius:50%; box-shadow:0 0 16px #eceae422}
#${ROOT} .landmark.chosen::before {box-shadow:0 0 22px #eceae433}
#${ROOT} .right {text-align:right; align-items:flex-end; gap:22px}
#${ROOT} .dossier {margin-top:auto; padding-bottom:28px; background:linear-gradient(270deg,#eceae447,transparent) bottom right/min(248px,100%) 1px no-repeat}
#${ROOT} .dossier small {font-size:11.5px; color:var(--ivory); letter-spacing:3.2px}
#${ROOT} .title {font:500 30px/1.15 var(--song); letter-spacing:3.6px; margin:10px 0 16px}
#${ROOT} .flavor {font-size:13px; color:#ced4daca; line-height:1.78; max-width:286px}
#${ROOT} .advance {font:500 28px/1.1 var(--song); letter-spacing:.18em; padding:6px 0 10px; text-align:right; min-width:min(148px,100%); background:linear-gradient(270deg,#eceae4e0,#eceae442 68%,transparent) bottom/100% 1px no-repeat}
#${ROOT} .retreat {color:rgba(236,234,228,.64); font-size:13.5px; letter-spacing:1.8px}
#${ROOT} .retreat:disabled {opacity:.4}
#${ROOT} .notice {position:absolute; bottom:22px; left:50%; transform:translateX(-50%); z-index:5; color:var(--ivory); background:radial-gradient(ellipse,#080b0f 35%,transparent); text-align:center; padding:10px 32px; pointer-events:none}
#${ROOT} .veil {position:absolute; inset:0; background:radial-gradient(ellipse,#10151cef,#06090dfc 86%); backdrop-filter:blur(12px); z-index:3; display:flex; flex-direction:column; gap:22px; align-items:center; text-align:center; justify-content:center; padding:24px}

#${ROOT} .veil .title {font-size:clamp(26px,4vw,48px); letter-spacing:.22em}
#${ROOT} .veil p {font:16px/1.9 var(--song); color:var(--bone); max-width:32em}
#${ROOT} .veil button {font-size:18px; padding:8px; color:#eceae4}
#${ROOT} .veil .pack {width:min(360px,90vw); overflow:auto; max-height:54vh}
#${ROOT} .veil .pack button {font-size:15px}
#${ROOT} .room {isolation:isolate; background:rgba(16,18,22,.72); backdrop-filter:blur(28px); text-align:left; padding:0}
#${ROOT} .room-art, #${ROOT} .room::before {position:absolute; inset:0; width:100%; height:100%; z-index:-1}
#${ROOT} .room-art {object-fit:cover; filter:saturate(.65)}
#${ROOT} .room::before {content:''; z-index:0; pointer-events:none; background:linear-gradient(0deg,#0c0d10dc,transparent 58%,#0c0d1040),linear-gradient(90deg,#0c0d109e,transparent 52%,#0c0d1080)}
#${ROOT} .room-body {position:relative; display:grid; width:100%; height:100%; overflow:auto; padding: max(68px,8vh) 6vw max(36px,7vh); grid-template-columns:minmax(0,1fr) minmax(400px,38%); gap:5vw; align-items:end; overflow-wrap:anywhere; overscroll-behavior:contain}
#${ROOT} .room-stock {grid-template-columns:minmax(250px,1fr) minmax(0,65%); gap:3vw; padding-inline:5vw; align-items:center}
#${ROOT} .room-intro {align-self:end; display:grid; justify-items:start; gap:18px; padding-bottom:12px; text-shadow:0 2px 14px #000,0 1px 3px #0008}
#${ROOT} .room-id {display:flex; align-items:center; gap:14px; font-size:13px; letter-spacing:4px; color:var(--bone)}
#${ROOT} .room-id::after {content:''; width:86px; height:1px; background:linear-gradient(90deg,var(--mist),transparent)}
#${ROOT} .room-intro .title {font-size:clamp(36px,4vw,72px); line-height:1.32; letter-spacing:.13em; margin:0; text-wrap:balance}
#${ROOT} .room-intro p {font-size:clamp(17px,1.4vw,24px); max-width:24em; text-wrap:pretty}
#${ROOT} .room svg {flex:none; width:1.35em; height:1.35em}
#${ROOT} .room-wallet, #${ROOT} .room .room-link {display:inline-flex; align-items:center; gap:10px; letter-spacing:1px; padding:10px 0; color:var(--bone)}
#${ROOT} .room .room-wallet {margin-top:8px; font:18px/1.5 var(--song); letter-spacing:2px; color:var(--ivory)}
#${ROOT} .room .room-link {font:15px/1.6 var(--song); text-align:left; min-height:44px}
#${ROOT} .room .room-link:disabled {color:var(--mist)}
#${ROOT} .room-sheet {align-self:end; display:grid; gap:14px; grid-template-rows:minmax(0,1fr) auto; max-height:100%; min-height:0}
#${ROOT} .room-list {display:grid; grid-auto-rows:max-content; gap:12px; overflow:auto; overscroll-behavior:contain; padding:3px; align-content:start; scroll-snap-type:y proximity}
#${ROOT} .room-stock .room-list {grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px}
/* Reserve three full comparison rows or four single-face rows; longer copy grows naturally. */
@media (min-width:1121px) and (min-height:740px) {
  #${ROOT} .room-list[data-deck=upgrade] {--row:174px; max-height:calc(3 * var(--row) + 26px)}
  #${ROOT} .room-list[data-deck=purge] {--row:128px; max-height:calc(4 * var(--row) + 36px)}
}
#${ROOT} .room-list .room-choice {scroll-snap-align:start}
#${ROOT} .room-list[data-deck] {scroll-padding-block:3px}
#${ROOT} .room-foot {display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; column-gap:14px; background:linear-gradient(90deg,#eceae40a,#eceae43d,#eceae40a) top/100% 1px no-repeat; padding-top:8px}
#${ROOT} .room-foot:empty {display:none}
#${ROOT} .room-foot .room-link:last-child {margin-left:auto}
#${ROOT} .room .room-choice {display:grid; position:relative; grid-template-columns:64px minmax(0,1fr); gap:16px; align-items:center; min-height:114px; padding:18px; text-align:left; background:linear-gradient(115deg,#ffffff13,transparent 65%),rgba(12,13,16,.68); backdrop-filter:blur(18px); border-radius:6px; font:inherit; letter-spacing:.6px; white-space:normal; transition:background-color .2s}
#${ROOT} .room .room-choice:enabled:is(:hover,:focus-visible) {background-color:rgba(46,47,50,.84); box-shadow:inset 0 0 24px #eceae40d; filter:none}
#${ROOT} .room .room-choice:disabled {color:var(--mist)}
#${ROOT} .room .room-choice:disabled .room-icon {opacity:.5}
#${ROOT} .room-stock .room-choice {padding:12px 16px 12px 12px; gap:14px; min-height:var(--row,120px)}
#${ROOT} .room-icon {display:grid; place-items:center; position:relative; background:radial-gradient(ellipse,#eceae410,transparent 75%); color:var(--bone)}
#${ROOT} .room-icon svg {width:40px; height:40px; stroke-width:1.15}
#${ROOT} .room-card {align-self:stretch; min-height:92px; color:#dbe9f3; background:#10151c; border-radius:3px}
#${ROOT} .room-card img {position:absolute; width:100%; height:100%; object-fit:cover; border-radius:inherit; filter:saturate(.58) brightness(.65)}
#${ROOT} .room-card svg {position:relative; width:36px; height:36px; filter:drop-shadow(0 1px 2px #000) drop-shadow(0 0 6px #070c13); background:radial-gradient(ellipse,#0b131fbb,transparent 72%)}
#${ROOT} .room-detail {display:grid; gap:6px; align-content:center}
#${ROOT} .room-head {display:flex; align-items:baseline; flex-wrap:wrap; justify-content:space-between; gap:4px 10px}
#${ROOT} .room-head strong {font:600 19px/1.3 var(--song); letter-spacing:1.5px}
#${ROOT} .room-head em {font:14px/1.4 sans-serif; color:var(--bone)}
#${ROOT} .room-meta {font-size:12px; letter-spacing:1px; color:var(--mist)}
#${ROOT} .room-effect {color:var(--bone); font-size:14px; line-height:1.55}
#${ROOT} .room-gain {font-size:16px; color:#a0dcbf}
#${ROOT} .room-effect.is-gain {color:#addbc7}
#${ROOT} .room-head .is-cost {color:#dfb3ab}
#${ROOT} .story-veil {padding:16px; background:#1011139c; backdrop-filter:blur(5px)}
#${ROOT} .story-sheet {width:min(540px,100%); max-height:100%; overflow:auto; overscroll-behavior:contain; text-align:left; padding:clamp(16px,3vw,32px); background:linear-gradient(145deg,#292a2c,#18191b 74%); box-shadow:0 18px 80px #0008; color:var(--ivory); overflow-wrap:anywhere}
#${ROOT} .story-head, #${ROOT} .story-input {display:flex; align-items:center; gap:12px}
#${ROOT} .story-head span {flex:1; color:var(--mist); letter-spacing:3px}
#${ROOT} .story-head button {flex:none; width:40px; height:40px; font:26px/1 sans-serif; padding:0}
#${ROOT} .story-sheet h2 {margin:12px 0; font:600 clamp(24px,4vw,32px)/1.4 var(--song); letter-spacing:3px}
#${ROOT} .story-sheet p {font:16px/1.85 var(--song); margin-bottom:22px}
#${ROOT} .story-sheet .story-choice {display:grid; grid-template-columns:auto 1fr; gap:4px 16px; width:100%; padding:15px 6px; border-top:1px solid #eceae42b; text-align:left; align-items:baseline}
#${ROOT} .story-choice small {font:12px/1.6 sans-serif; letter-spacing:1px; color:var(--mist)}
#${ROOT} .story-choice small:not(:first-child) {grid-column:2}
#${ROOT} .story-choice:hover {background:#eceae409}
#${ROOT} .story-input {margin-top:16px; padding:4px 8px 4px 14px; background:#0e0f11a6}
#${ROOT} .story-input input {flex:1; font:16px/1.5 var(--song); background:none; color:inherit; border:0; box-shadow:none}
#${ROOT} .story-input input::placeholder {color:var(--mist)}
#${ROOT} .story-input button {flex:none; font-size:16px}
#${ROOT} .story-input button:disabled {opacity:.45}
@media (max-width:1120px) {
  #${ROOT} .room-stock .room-list {grid-template-columns:1fr}
}
@media (max-width:760px), (max-height:510px) {
  #${ROOT} :is(.back,.mobile,.retreat,.pack button) {min-width:40px; min-height:40px}
  #${ROOT} .advance {min-height:40px}
  #${ROOT} .vitals .meter {font-size:11px}
  #${ROOT} .notice:empty {display:none}
  #${ROOT} .notice {width:max-content; max-width:90%; overflow-wrap:anywhere; padding:8px 12px}
  #${ROOT} .notice:has(+ .veil) {top:0; bottom:auto; max-width:calc(100% - 160px); left:0; transform:none; max-height:60px; overflow:auto; pointer-events:auto}
  #${ROOT} .notice:not(:empty) + .veil {padding-top:68px; overflow:auto; justify-content:safe center}
  #${ROOT} .notice:not(:empty) + .room .room-body {padding-top:0}
  #${ROOT} .room-body {display:flex; flex-direction:column; align-items:stretch; gap:22px; padding:68px var(--gutter) max(24px,env(safe-area-inset-bottom))}
  #${ROOT} .room-intro, #${ROOT} .room-sheet {align-self:stretch; flex:none; gap:10px; max-height:none; padding:0}
  #${ROOT} .room-intro {margin-top:auto}
  #${ROOT} .room-intro .title {font-size:32px}
  #${ROOT} .room-list {overflow:visible; padding:0}
  #${ROOT} .room .room-choice {grid-template-columns:48px 1fr; gap:12px; padding:12px}
  #${ROOT} .room .room-link, #${ROOT} .room .room-wallet {margin:0; padding:4px 0; font-size:14px}
  #${ROOT} .room-foot {padding-top:10px}
  #${ROOT} .room-stock {display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:fit-content(45%) minmax(0,1fr)}
  #${ROOT} .room-stock .room-intro,
  #${ROOT} .room-stock .room-list {overflow:auto}
}
@media (max-height:510px) and (orientation:landscape) {
  #${ROOT} .room-stock {grid-template-columns:minmax(0,1fr) minmax(0,60%); grid-template-rows:minmax(0,1fr)}
  #${ROOT} .room-stock .room-intro {margin-top:0; align-content:safe center}
  #${ROOT} .team, #${ROOT} .right {margin-block:10px; gap:8px}
  #${ROOT} .dossier {overflow:auto; padding-bottom:10px}
  #${ROOT} .dossier .title {font-size:22px; margin:6px 0}
  #${ROOT} .advance, #${ROOT} .retreat {flex:none}
}
#${ROOT} .mobile {display:none}
@container (max-width:740px) {
  #${ROOT} .star:not(.landmark) .label {font-size:clamp(11px,2.7cqw,14px); letter-spacing:.5px}
  #${ROOT} .label small {display:block; margin-top:2px}
  #${ROOT} .label small::before {content:none}
  #${ROOT} .star.center .label {left:50%; transform:translateX(-50%); bottom:calc(50% + 18px); text-align:center}
  #${ROOT} .star.landmark .label {font-size:clamp(12px,3.85cqw,16.5px); letter-spacing:1px; left:calc(50% + 34px)}
}
@media (max-width: 760px) {
  #${ROOT} {grid-template-columns:1fr; grid-template-rows:auto minmax(0,1fr) auto auto; padding:0; --gutter:clamp(12px,4.65vw,22px)}
  #${ROOT}::before {background:linear-gradient(180deg,#070a0ef5,#080b1094 12%,#090d1270 48%,#080b0fbd 80%,#070a0efa),radial-gradient(ellipse 88% 58% at 50% 48%,#090d1238,#06090dc7 92%)}
  #${ROOT} .desktop, #${ROOT} .dossier, #${ROOT} .team .kicker, #${ROOT} .vitals > div, #${ROOT} .vitals .sta {display:none}
  #${ROOT} .mobile {display:inline}
  #${ROOT} .top {grid-template-columns:1fr auto; margin:0 var(--gutter); padding:10px 0 4px; gap:0; min-height:78px}
  #${ROOT} .back {margin-right:env(safe-area-inset-right)}
  #${ROOT} .top > div:first-child {padding-right:calc(110px + env(safe-area-inset-right))}
  #${ROOT} .location {font-size:18px; letter-spacing:2.4px; margin-right:11px}
  #${ROOT} .radio {grid-area:2/1/3/-1; max-width:none; text-align:left; font-size:11.5px; letter-spacing:.5px}
  #${ROOT} .map {grid-row:2; margin:0; mask-image:linear-gradient(transparent,#000e 7%,#000 14%,#000 88%,#000d 94%,transparent)}
  #${ROOT} .sky {min-height:1070px; margin:0 5px 0 14px}
  #${ROOT} .star.next:not(.landmark) .label {font-size:clamp(12px,3.4vw,14.5px)}
  #${ROOT} .star.chosen:not(.landmark) .label {font-size:clamp(12px,3.7vw,16px)}
  #${ROOT} .team, #${ROOT} .right {flex-direction:row; justify-content:space-between; margin:0 var(--gutter); align-items:center; gap:10px; background:var(--hair) top/100% 1px no-repeat; padding:14px 0}
  #${ROOT} .team {grid-row:3}
  #${ROOT} .members {display:flex; gap:12px; overflow:auto}
  #${ROOT} .member {flex:none; display:block}
  #${ROOT} .portrait {width:36px; height:36px; border-radius:50%; mask-image:none; overflow:hidden; margin-bottom:4px}
  #${ROOT} .portrait img {width:60px; top:-3px}
  #${ROOT} .load {flex:none; background:none; margin:0; padding:0; font-size:11.5px; text-align:right}
  #${ROOT} .load .track {margin:5px 0}
  #${ROOT} .right {flex-direction:row-reverse; padding-bottom:max(16px,env(safe-area-inset-bottom))}
  #${ROOT} .advance {font-size:21px; min-width:108px}
  #${ROOT} .notice {bottom:176px}
}
`;

const pad = n => String(n).padStart(2, '0');
const bar = (pct, extra = '') => `<span class="track ${extra}"><i style="width:${Math.min(100, Math.max(0, pct))}%"></i></span>`;
const button = (action, label, attrs = '') => `<button type="button" data-spire-action="${action}" ${attrs}>${label}</button>`;
const modal = (title, body) => `<div class="veil" role="dialog" aria-modal="true"><div class="title">${esc(title)}</div>${body}</div>`;

const roomKind = { merchant:'游商', rest:'休整', scout:'侦察', event:'奇遇', scavenge:'搜刮' };
const rarityName = { common:'普通', uncommon:'精良', rare:'稀有', signature:'专属' };
const slotName = { weapon:'武器', armor:'防具', accessory:'饰品', treasure:'遗物' };
const stockIcon = { food:'food', water:'bottle', scrap:'tool', medicine:'pill', meds:'pill', ammo:'combat', wood:'box', blueprint:'map' };
const tacticalIcon = { surv_it_medshot:'pill', craft_stim_shot:'potion', craft_frag_grenade:'flame', craft_smoke_bomb:'bottle', craft_caltrops:'combat' };
const join = values => values.filter(Boolean).join(' · ');
const kgText = n => `${+Number(n).toFixed(2)} kg`;

// Choices retain the engine's source order and indices, even when already taken or sold.
function roomChoice(id, { name, icon, card, status, meta, effects = [], gain, cost, disabled, menu }) {
    const visual = card ? `<img src="${esc(cardMoodArtUrl(card))}" alt="">${cardArtSvg(card)}` : RECORD_ICONS[icon] || RECORD_ICONS.box;
    const label = `<span class="room-icon${card ? ' room-card' : ''}">${visual}</span><span class="room-detail">
        <span class="room-head"><strong>${esc(name)}</strong><em${cost ? ' class="is-cost"' : ''}>${esc(status)}</em></span>
        ${meta ? `<span class="room-meta">${esc(meta)}</span>` : ''}
        ${effects.filter(Boolean).map(text => `<span class="room-effect">${esc(text)}</span>`).join('')}
        ${gain ? `<span class="room-effect is-gain">${esc(gain)}</span>` : ''}</span>`;
    return button(menu ? 'menu' : 'room', label, `class="room-choice" data-${menu ? 'menu' : 'choice'}="${esc(id)}" ${disabled ? 'disabled' : ''}`);
}

function cardEffects(card) {
    return [describeKeywords(card.keywords || card, 'wasteland'), describeEffects(card.effects, 'wasteland')].filter(Boolean).join('；');
}

function rewardPreview(slot) {
    const { name, card, gear, item, rarity } = slot;
    if (card) return { name:localizeCombatCardName(name || card, 'wasteland'), card, meta:join(['卡牌', rarityName[rarity], CARD_TYPE_LABELS[card.type], `${card.cost} 费`]), effects:[cardEffects(card)] };
    const key = inventoryIconKey(name);
    const icon = key !== 'generic' ? key : ({ weapon:'weapon', armor:'armor', accessory:'ring', treasure:'gem' })[gear?.slot] || (item ? 'potion' : 'box');
    if (gear) {
        const { bonus, passive } = gear;
        const meta = join(['装备', rarityName[rarity], slotName[gear.slot], bonus && `${getSkillStatLabel(bonus.ability)} +${bonus.amount}`]);
        const effect = passive && `${localizeCombatText(passive.name, 'wasteland')} · ${describeTrigger(passive.trigger, passive.cardType, passive, 'wasteland')}${describeEffects(passive.effects, 'wasteland')}`;
        return { name, icon, meta, effects:[effect || localizeCombatText(gear.description, 'wasteland')] };
    }
    return { name, icon:tacticalIcon[item?.itemId] || icon, meta:join([item ? '道具' : '杂物', rarityName[rarity], item?.count > 1 && `× ${item.count}`]),
        effects:[describeEffects(item?.effects, 'wasteland') || localizeCombatText(item?.description || slot.origin, 'wasteland')] };
}

function deckChoice(mode, card, index) {
    const upgrade = mode === 'upgrade';
    const meta = join([rarityName[card.rarity], CARD_TYPE_LABELS[card.type], describeKeywords({ inscription:card.inscription }, 'wasteland'),
        card.bonus?.damage && `伤害 +${card.bonus.damage}`, card.bonus?.block && `格挡 +${card.bonus.block}`]);
    const gain = upgrade && `打磨后 · ${cardEffects({ effects:card.upEffects, keywords:card.upKeywords ?? card.keywords })}`;
    return roomChoice(`${mode}:${index}`, { card:{ ...card, id:card.cardId }, name:localizeCombatCardName(card, 'wasteland') + (card.upgraded ? '+' : ''),
        meta, effects:[cardEffects(card)], gain,
        status:upgrade && card.cost !== card.upCost ? `${card.cost} → ${card.upCost} 费` : `${card.cost} 费` });
}

function memberRow(member, portrait) {
    const down = isSpireDowned(member);
    const max = Math.max(1, Math.round(Number(member.maxHp) || 100));
    const hp = down ? 0 : tacticalHp(member, max, 'expedition');
    const stamina = Math.min(100, Math.max(0, Math.round(member.stamina ?? 100)));
    const injury = describeInjuryTier(Math.max(member.injury || 0, 100 - 100 * hp / max));
    const severe = member.wounds?.some(w => /重伤|重度|重创/.test(w.label || w) || ['heavy', 'severe'].includes(w.severity));
    const status = member.dead || member.status === 'dead' ? '阵亡' : down || severe || injury.pct >= 60 ? '重伤'
        : injury.pct || member.wounds?.length ? '轻伤' : stamina <= 0 || member.energy === 0 ? '力竭' : '';
    return `<div class="member ${status ? 'hurt' : ''}" title="${esc(member.name)} ${esc(status)} ${hp} / ${max}">
      <div class="portrait"><img data-spire-portrait="${esc(member.id)}" alt="${esc(member.name)}" ${portrait ? `src="${esc(portrait)}"` : ''}></div>
      <div class="vitals">
        <div><span class="name">${esc(member.name)}</span><span class="alert">${esc(status)}</span></div>
        <div>${member.id === 'lead' ? '队长 · ' : ''}${esc(member.roleTitle || member.occupation || '幸存者')}</div>
        <div class="meter">生命<span class="health">${hp} / ${max}</span></div>${bar(100 * hp / max)}
        <div class="meter">体力<span>${stamina}%</span></div>${bar(stamina, 'sta')}
      </div></div>`;
}

function skyMap(exp, available, selected) {
    const walked = new Set(exp.nodes.map(n => n.id));
    const points = new Map();
    let labels = '', paths = '';
    for (const row of exp.spireMap.floors) {
        const floor = row[0].floor;
        const y = [0, 692, 632, 568, 496, 412, 336, 268, 202, 134, 62][floor];
        const top = 100 * y / 736;
        labels += `<span class="ruler ${floor === selected?.floor ? 'gold' : floor % 5 ? '' : 'mark'}" style="top:${top}%">${pad(floor)}</span>`;
        for (const node of row) {
            const x = 50 + (node.col - .5) * (row.length === 2 ? 87 : 78);
            const next = available.includes(node);
            const chosen = selected?.id === node.id;
            const past = walked.has(node.id);
            const skipped = !past && floor <= exp.currentFloor;
            const state = chosen ? 'chosen' : next ? 'next' : past ? 'past' : skipped ? 'skipped' : '';
            const side = row.length === 1 ? 'landmark' : x < 50 ? 'west' : x === 50 ? 'center' : 'east';
            points.set(node.id, { x, y });
            for (const id of node.prevIds) {
                const from = points.get(id);
                const dy = (from.y - y) * .46;
                const active = walked.has(id) && (past || next);
                const stroke = !active ? '#eceae429' : next && !chosen ? '#eceae4a8' : '#eceae4d6';
                paths += `<path d="M${from.x} ${from.y} C${from.x} ${from.y - dy},${x} ${y + dy},${x} ${y}" stroke="${stroke}" stroke-width="${active ? 1.6 : 1}" vector-effect="non-scaling-stroke"/>`;
            }
            const kind = node.kindLabel && !skipped ? `<small>${esc(node.kindLabel)}</small>` : '';
            labels += button('node', `<span class="dot"></span><span class="label">${esc(node.title)}${kind}</span>`,
                `class="star ${side} ${state} ${node.kind === 'elite' ? 'elite' : ''}" style="left:${x}%;top:${top}%" data-node-id="${esc(node.id)}" data-floor="${floor}" aria-pressed="${chosen}" ${next ? '' : 'disabled'}`);
        }
    }
    return `<div class="map"><div class="sky"><svg class="paths" viewBox="0 0 100 736" fill="none" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>${labels}</div></div>`;
}

export function createSpirePanel({
    global = globalThis.window || globalThis, replayState, onMoveNode, onExtract, onDiscardLoot,
    resolvePortrait, readDeck, onOpenEncounter, onEnterStoryNode, onSubmitStory, onBackToCamp, onLoadGame, onNewGame,
} = {}) {
    let root, state, config, exp, selectedId, discard, noticeTimer;
    let packOpen = false, busy = false, destroyed = false, revision = 0;
    let storyRequest = null, storyError = '', menu = '', deck, paint = 0;
    let question = null, storyResult = null, storyText = '';
    const portraits = new Map();

    const isOpen = () => root?.dataset.open === '1';
    const resourceName = id => config?.resources?.find(r => r.id === id)?.name || ({ food: '口粮', water: '净水', scrap: '废铁', blueprint: '图纸', medicine: '药品', meds: '药品', ammo: '弹药', wood: '木材' })[id] || id;
    const candidates = () => exp.pendingRoom || exp.pendingStory || exp.pendingEncounter || exp.pendingAmbush ? []
        : (exp.spireMap.floors[exp.currentFloor] || []).filter(n => !exp.currentNodeId || n.prevIds.includes(exp.currentNodeId));

    function notice(text) {
        clearTimeout(noticeTimer);
        const el = root?.querySelector('.notice');
        if (!el) return;
        el.textContent = text;
        noticeTimer = setTimeout(() => { el.textContent = ''; }, 3000);
    }

    function storyOverlay() {
        const event = storyResult || question;
        const actions = storyResult ? button('story-next', '继续', 'class="story-next"') : event.choices.map((choice, index) => {
            const { stamina, hp } = choice.effects;
            const costs = Object.entries(choice.cost).map(([id, n]) => `${resourceName(id)} −${n}`);
            const detail = [choice.desc, stamina && `体力 −${stamina}`, hp && `生命 −${hp}%`, ...costs].filter(Boolean).join(' · ');
            return button('story-choice', `<small>${pad(index + 1)}</small><span>${esc(choice.label)}</span>${detail ? `<small>${esc(detail)}</small>` : ''}`,
                `class="story-choice" data-index="${index}"`);
        }).join('') + `<div class="story-input"><input aria-label="自定义行动" placeholder="我打算……" value="${esc(storyText)}">
            ${button('story-custom', '行动', storyText.trim() ? '' : 'disabled')}</div>`;
        return `<div class="veil story-veil" role="dialog" aria-modal="true" aria-labelledby="spire-story-title">
            <section class="story-sheet"><div class="story-head"><span>${pad(exp.currentFloor)} 层 · ${storyResult ? '行动结果' : esc(event.badgeLabel)}</span>
            ${button(storyResult ? 'story-next' : 'story-close', '×', 'aria-label="关闭"')}</div>
            <h2 id="spire-story-title">${esc(event.title)}</h2><p>${esc(event.summary)}</p>${actions}</section></div>`;
    }

    function roomOverlay(node, room, load, sceneUrl) {
        const event = room?.kind === 'event' && spireRoomEvent(room);
        const title = menu ? (menu === 'upgrade' ? '打磨卡牌' : '删牌') : event ? event[0] : node.title;
        const art = getSpireRoomSceneBgUrl(room?.kind) || sceneUrl;
        const link = (action, icon, label, attrs = '') => button(action, RECORD_ICONS[icon] + esc(label), `class="room-link" ${attrs}`);
        const exit = (choice, label) => link('room', 'retreat', label, `data-choice="${choice}"`);
        const gains = resources => Object.entries(resources || {}).map(([k,n]) => `${resourceName(k)} +${n}`);
        const points = deck?.points ?? 0;
        const stock = room?.stock;
        let story = event ? event[1] : node.flavor;
        let body = '', foot = '', wallet = '', gain = '';
        if (!room) {
            story = storyError || '正在展开废土遭遇…';
            if (storyError) foot = link('retry', 'restart', '重试生成') + link('back', 'retreat', '返回营地');
        } else if (room.result) {
            story = room.result;
            gain = join(gains(room.gains));
            foot = exit('continue', '继续');
        } else if (menu) {
            const choices = menu === 'upgrade' ? deck.upgrades : deck.removals;
            body = choices.map((row, i) => deckChoice(menu, row, i)).join('');
            story = menu === 'upgrade' ? `可打磨 ${choices.length} 张` : `${stock.purgePrice} 积分 · 限 1 次`;
            foot = link('menu', 'back', '返回');
        } else if (room.kind === 'rest') {
            const count = deck?.upgrades?.length || 0;
            body = roomChoice('rest', { name:'休整恢复', icon:'flame', status:'未倒下队员', gain:'生命 +30% · 体力 +20 · 精力 +15' })
                + roomChoice('upgrade', { menu:true, name:'打磨卡牌', icon:'layers', status:'1 张', effects:[`可打磨 ${count} 张`], disabled:!count });
        } else if (room.kind === 'merchant') {
            body = stock.goods.map(({ slot, price, weight, sold }, i) => {
                const item = spireBagItem(slot);
                const preview = rewardPreview(slot);
                const lock = sold ? '售罄' : points < price ? '积分不足' : item && !checkSpireLoad(load, {}, [item]).ok ? '超重' : '';
                return roomChoice(`buy:${i}`, { ...preview, status:join([`${price} 积分`, lock]),
                    meta:join([preview.meta, weight && kgText(weight)]), disabled:lock });
            }).join('');
            const unavailable = stock.purgeUsed || !deck?.removals?.length || points < stock.purgePrice;
            foot = link('menu', 'layers', stock.purgeUsed ? '已删牌' : `删牌 · ${stock.purgePrice} 积分 · 限 1 次`, `data-menu="purge" ${unavailable ? 'disabled' : ''}`)
                + exit('leave', '离开摊位');
        } else if (room.kind === 'scavenge') {
            gain = `生存积分 +${room.points}`;
            let canTake = false;
            body = room.finds.map(({item, key, count, taken}, i) => {
                const resources = item ? {} : { [key]: count };
                const weight = spireWeight(item ? [item] : resources);
                const lock = taken ? '已装入' : !checkSpireLoad(load, resources, item ? [item] : []).ok ? '超重' : '';
                if (!lock) canTake = true;
                const preview = item?.reward ? rewardPreview(item.reward) : { name:item?.name || resourceName(key), icon:stockIcon[key] };
                return roomChoice(`take:${i}`, { ...preview, name:`${preview.name} × ${count || item?.count || 1}`,
                    meta:join([preview.meta, kgText(weight)]), status:lock || '装入行囊', disabled:lock });
            }).join('');
            foot = link('room', 'bag', '装入可携物资', `data-choice="take-all" ${canTake ? '' : 'disabled'}`) + exit('leave', '离开');
        } else if (event) {
            body = event.slice(2).map(([label, effect], i) => {
                const { stat, stamina, hp, resources, points, reward } = effect;
                const benefits = join([effect.rescue && '营救幸存者', ...gains(resources), points && `生存积分 +${points}`, reward && `${reward === 'card' ? '卡牌' : slotName[reward]} × 1`]);
                return roomChoice(`event:${i}`, { name:label.split(' · ')[0], icon:i ? 'search' : 'compass',
                    cost:stamina || hp, status:join([stamina && `体力 −${stamina}`, hp && `生命 −${hp}%`]),
                    gain:stat ? `${getSkillStatLabel(stat)}检定 → ${benefits}` : benefits });
            }).join('');
            foot = exit('avoid', '绕行');
        } else {
            body = roomChoice('mark', { name:'标记敌情路线', icon:'map', gain:'撤离风险 −6% · 下战先手' })
                + roomChoice('cache', { name:'摸索暗格', icon:'search', gain:`${resourceName('food')} +1 · 生存积分 +18` });
        }
        if (room?.kind === 'merchant') wallet = `<span class="room-wallet">${RECORD_ICONS.money}生存积分 ${esc(points)}</span>`;
        const pack = room && !room.result && !menu && room.kind !== 'rest'
            ? link('pack', 'bag', `本趟行囊 · ${load.usedKg} / ${load.capacityKg} kg`) : '';
        const wide = menu || room?.kind === 'merchant' || room?.kind === 'scavenge';
        return `<div class="veil room" role="dialog" aria-modal="true" aria-label="${esc(title)}"><img class="room-art" src="${esc(art)}" alt="">
          <section class="room-body${wide ? ' room-stock' : ''}">
            <div class="room-intro"><div class="room-id">${esc(pad(node.floor))} 层 · ${roomKind[room?.kind] || '遭遇'}</div>
              <div class="title">${esc(title)}</div><p>${esc(story)}</p>${gain ? `<span class="room-gain">${esc(gain)}</span>` : ''}${wallet}${pack}</div>
            <div class="room-sheet"><div class="room-list"${menu ? ` data-deck="${esc(menu)}"` : ''}>${body}</div><div class="room-foot">${foot}</div></div>
          </section></div>`;
    }

    function focusChosenNode() {
        if (!isOpen()) return;
        const map = root.querySelector('.map');
        const chosen = map?.querySelector('.chosen');
        // 横竖屏的地图高度不同，不能沿用上个视口的滚动像素。
        if (chosen) map.scrollTop = chosen.offsetTop - map.clientHeight * .66;
    }

    function render(focus = false) {
        const frame = ++paint;
        const scroll = root.querySelector('.map')?.scrollTop || 0;
        const teamScroll = root.querySelector('.team')?.scrollTop || 0;
        let sceneUrl = getSpireMapBgUrl(exp?.spireMap?.biome);
        if (!sceneUrl) {
            const dest = resolveDestinationById(state, config, exp?.destId)
                || { id: exp?.destId, name: exp?.destName || state.gameOver?.location };
            sceneUrl = getSpireMapBgUrl(dest.biome) || resolveDestinationBgSpec(dest).url;
        }
        const scene = `<img class="scene" src="${esc(sceneUrl)}" alt="">`;
        if (state.gameOver?.gameOver) {
            root.innerHTML = scene + modal('求生终结', `<p>${esc(state.gameOver.summary)}</p>${button('load', '读取存档')}${button('new', '开启新局')}`);
            return;
        }
        const { clock = {}, awayRaidWarning: raid } = state;
        const available = candidates();
        const chosen = available.find(n => n.id === selectedId) || available[0] || exp.nodes.at(-1);
        const load = computeExpeditionCarryState(state, exp);
        const { usedKg, capacityKg, ratio, overloaded } = load;
        const { percent } = computeExtractionAmbushChance(state, exp);
        const party = exp.squad.map(id => state.survivors.byId[id]).filter(Boolean);
        const members = party.map(m => {
            const sync = global.__IGS_SURVIVAL_SPRITE_RESOLVE__?.(m.name || m.id, '平和', { survivor: m });
            if (sync?.url && sync.source !== 'silhouette') portraits.set(m.id, sync.url);
            if (!portraits.has(m.id) && resolvePortrait) {
                void Promise.resolve(resolvePortrait(m)).then(result => {
                    if (!isOpen() || paint !== frame || !result?.url || result.source === 'silhouette') return;
                    portraits.set(m.id, result.url);
                    const img = [...root.querySelectorAll('img[data-spire-portrait]')].find(el => el.dataset.spirePortrait === m.id);
                    if (img) img.src = result.url;
                }).catch(() => {});
            }
            return memberRow(m, portraits.get(m.id) || m.portraitUrl);
        }).join('');
        const locked = exp.pendingEncounter || exp.pendingAmbush ? 'disabled' : '';
        const loot = Object.entries(exp.bagLoot).map(([key, n]) => button('discard', `${esc(resourceName(key))} × ${n}<small>丢弃</small>`, `data-key="${esc(key)}" ${locked}`));
        for (const item of exp.bagItems) loot.push(button('discard', `${esc(item.name)}<small>丢弃</small>`, `class="gold" data-item="${esc(item.id)}" ${locked}`));
        for (const source of ['broughtSupplies', 'tacticalBag']) {
            for (const [key, n] of Object.entries(exp[source] || {})) if (n > 0) loot.push(button('discard',
                `${esc(resourceName(key))} × ${n}<small>丢弃</small>`, `data-item="${source}:${esc(key)}" ${locked}`));
        }
        const pack = `<div class="pack">${loot.join('') || '暂无收获'}</div>`;
        let overlay = '';
        if (exp.pendingAmbush) overlay = modal(exp.pendingAmbush.enemyName || '拦路者', button('fight-ambush', '正面突围') + button('decoy-drop', '丢弃部分行囊脱身'));
        else if (discard) overlay = modal(discard.name, button('confirm', '丢弃') + (discard.count > 1 ? button('all', `全部丢弃 · ${discard.count}`) : '') + button('cancel', '取消'));
        else if (packOpen) overlay = modal('本趟行囊', pack + button('cancel', '返回'));
        else if (question || storyResult) overlay = storyOverlay();
        else if (exp.pendingRoom || (exp.pendingStory && (storyRequest || storyError))) overlay = roomOverlay(chosen, exp.pendingRoom, load, sceneUrl);
        const alert = raid ? `<span class="alert">${esc(raid.enemyName)} · ${esc(raid.etaSlots * 2)} 层后</span>（留守防线 ${esc(raid.defense)}）` : '';
        root.innerHTML = `${scene}<div class="top">
          <div><span class="location">${esc(exp.destName)}</span><span class="gold">${pad(chosen?.floor || 1)}</span> / 10</div>
          <div class="radio">营地 · DAY ${pad(clock.day || 1)} ${esc(clock.slotName || TIME_SLOTS[clock.slotIndex ?? clock.slot] || '')}${alert}</div>
          ${button('back', '返回<span class="desktop">营地</span>', 'class="back"')}
        </div><div class="team"><div class="kicker">出征小队<span>${exp.squad.length}</span></div><div class="members">${members}</div>
          <div class="load ${overloaded ? 'over' : ''}">负重　${usedKg} / ${capacityKg} kg · ${({light:"轻装",heavy:"偏重",strained:"沉重",overloaded:"满载"})[load.status]}${bar(100 * ratio)}${button('pack', `行囊 · ${loot.length}`, 'class="mobile"')}</div>
          <div class="desktop"><div class="kicker">本趟行囊</div>${pack}</div>
        </div>${skyMap(exp, available, chosen)}
        <div class="right"><div class="dossier"><small>${esc(chosen?.kindLabel)}</small><div class="title">${esc(chosen?.title)}</div><div class="flavor">${esc(chosen?.flavor)}</div></div>
          ${overloaded ? `<span class="alert">${SPIRE_LOAD_LIMIT}</span>` : ''}
          ${button('advance', exp.pendingStory ? '查看遭遇' : '继续推进', `class="advance" ${overloaded && !exp.pendingEncounter && !exp.pendingStory ? 'disabled' : ''}`)}
          ${button('attempt', `提前撤离 · <span class="desktop">拦路风险 </span><span class="gold">${percent}%</span>`, `class="retreat" ${exp.pendingEncounter || exp.pendingAmbush || exp.pendingStory ? 'disabled' : ''}`)}
        </div><div class="notice" role="status"></div>${overlay}`;
        const art = root.querySelector('.room-art');
        if (art) art.onerror = () => {
            art.onerror = null;
            art.src = resolveDestinationBgSpec(resolveDestinationById(state, config, exp.destId) || { name: exp.destName }).url;
        };
        if (focus) focusChosenNode();
        else root.querySelector('.map').scrollTop = scroll;
        root.querySelector('.team').scrollTop = teamScroll;
        if (overlay) {
            for (const el of root.querySelectorAll('.top,.team,.map,.right')) el.inert = true;
            (root.querySelector('.room-sheet button:enabled') || root.querySelector('.veil button:enabled'))?.focus({ preventScroll: true });
        }
    }

    function cancelStory() {
        storyRequest?.abort();
        storyRequest = null;
    }

    async function enterStory(retry = false) {
        if (storyRequest) return;
        const request = storyRequest = new AbortController();
        storyError = '';
        render();
        try {
            const result = await onEnterStoryNode(exp, exp.nodes.at(-1), request.signal, retry, config);
            if (request.signal.aborted) return;
            if (result?.event) question = result.event;
            else if (result?.ok !== true) storyError = result?.message || '废土遭遇生成失败';
        } catch (error) {
            if (!request.signal.aborted) storyError = error.message || '废土遭遇生成失败';
        } finally {
            if (storyRequest === request) storyRequest = null;
            if (!request.signal.aborted && isOpen()) render();
        }
    }

    function close() {
        cancelStory();
        revision++;
        paint++;
        portraits.clear();
        storyText = storyError = menu = '';
        question = storyResult = null;
        clearTimeout(noticeTimer);
        if (root) root.dataset.open = '0';
        return { ok: true };
    }

    async function refresh(view = null) {
        if (!isOpen() || destroyed) return { ok: false, reason: 'closed' };
        const seq = ++revision;
        const next = view?.preview ? view : await replayState();
        if (seq !== revision || !isOpen()) return { ok: false, reason: 'superseded' };
        if (!next || next.ok === false) return { ok: false, reason: 'replay-unavailable' };
        state = next.preview || next;
        config = next.config;
        exp = state.expeditions?.byId && activeSpire(state);
        if (!exp && !state.gameOver?.gameOver) {
            close();
            return { ok: false, reason: 'spire-not-active' };
        }
        deck = ['rest', 'merchant'].includes(exp?.pendingRoom?.kind) ? await readDeck?.() : null;
        if (seq !== revision || !isOpen()) return { ok: false, reason: 'superseded' };
        menu = '';
        selectedId = discard = null;
        packOpen = false;
        root.style.visibility = '';
        render(true);
        return { ok: true };
    }

    async function rally(expId) {
        if (!isOpen() || exp?.expId !== expId || (busy && !storyRequest)) {
            return { ok: false, reason: 'spire-busy', message: '行动中，请稍后重试' };
        }
        cancelStory();
        busy = true;
        try {
            const result = await onExtract({ expId, mode: 'attempt' });
            if (!result.ok) return result;
            question = storyResult = null;
            const updated = await refresh(result);
            if (updated.reason === 'spire-not-active') await onBackToCamp?.();
            else if (!updated.ok) return updated;
            return result;
        } finally {
            busy = false;
        }
    }

    async function handleClick(event) {
        const btn = event.target.closest('[data-spire-action]');
        if (!btn || busy || btn.disabled || !isOpen()) return;
        const { spireAction: action, nodeId, key, item } = btn.dataset;
        if (storyRequest && action === 'advance') return;
        busy = true;
        btn.disabled = true;
        root.setAttribute('aria-busy', 'true');
        try {
            if (action === 'new' || action === 'load') {
                const result = await (action === 'load' ? onLoadGame() : onNewGame());
                if (result?.ok !== false) close();
                return;
            }
            if (action === 'retry') { await enterStory(true); return; }
            if (action === 'story-close') { question = null; render(); return; }
            if (action === 'story-next') {
                storyResult = null;
                const next = await refresh();
                if (next.reason === 'spire-not-active') await onBackToCamp?.();
                return;
            }
            if (action === 'story-choice' || action === 'story-custom') {
                const custom = action === 'story-custom';
                const result = await onSubmitStory(exp, custom ? { kind: 'custom', text: storyText.trim() }
                    : { kind: 'choice', choiceIdx: Number(btn.dataset.index) });
                if (!isOpen()) return;
                if (!result.ok) { notice(result.message || '行动受阻，请重试'); return; }
                const run = result.preview.expeditions.byId[exp.expId];
                storyResult = { title: question.title, summary: run.nodes.at(-1).outcomeText };
                question = null;
                storyText = '';
                render();
                return;
            }
            if (action === 'menu') { menu = btn.dataset.menu || ''; render(); return; }
            if (action === 'back') { close(); await onBackToCamp?.(); return; }
            if (action === 'node' && nodeId !== selectedId) {
                selectedId = nodeId;
                render();
                return;
            }
            if (action === 'pack' || action === 'cancel' || action === 'discard') {
                packOpen = action === 'pack';
                discard = action !== 'discard' ? null : key ? { key, name: resourceName(key), count: exp.bagLoot[key] }
                    : { item, name: exp.bagItems.find(i => i.id === item)?.name || resourceName(item.split(':')[1]) };
                render();
                return;
            }
            const { expId } = exp;
            let result;
            if (action === 'room') {
                result = await onMoveNode({ expId, nodeId: exp.currentNodeId, optionId: btn.dataset.choice });
            } else if (action === 'confirm' || action === 'all') {
                result = await onDiscardLoot({ expId, resources: discard.key ? { [discard.key]: action === 'all' ? discard.count : 1 } : {}, itemIds: discard.item ? [discard.item] : [] });
            } else if (['attempt', 'fight-ambush', 'decoy-drop'].includes(action)) {
                cancelStory();
                result = await onExtract({ expId, mode: action });
            } else if (!exp.pendingEncounter && !exp.pendingStory) {
                const next = candidates().find(n => n.id === selectedId) || candidates()[0];
                if (!next) return;
                result = await onMoveNode({ expId, nodeId: next.id });
            }
            if (!isOpen()) return;
            if (result?.ok === false) { notice(result.message || '行动受阻，请重试'); return; }
            const updated = await refresh(result);
            if (!updated.ok) {
                if (updated.reason === 'spire-not-active') await onBackToCamp?.();
                else notice('暂时失去联络');
                return;
            }
            if (state.gameOver?.gameOver || exp.pendingAmbush || exp.expId !== expId) return;
            const node = exp.nodes.at(-1);
            if (exp.pendingEncounter) result = await onOpenEncounter(exp, exp.pendingEncounter);
            else if (exp.pendingStory) {
                await enterStory();
            }
            if (result?.ok === false) notice(result.message || '暂时失去联络，请重试');
        } catch {
            notice('行动受阻，请重试');
        } finally {
            busy = false;
            btn.disabled = false;
            root?.removeAttribute('aria-busy');
        }
    }

    async function open(opts = {}) {
        const doc = global.document;
        if (destroyed || !doc?.body) return { ok: false, reason: 'unavailable' };
        if (!root) {
            if (!doc.getElementById(SPIRE_PANEL_STYLE_ID)) {
                const style = doc.createElement('style');
                style.id = SPIRE_PANEL_STYLE_ID;
                style.textContent = CSS;
                doc.head.appendChild(style);
            }
            root = doc.createElement('div');
            root.id = ROOT;
            global.addEventListener?.('resize', focusChosenNode);
            root.addEventListener('click', handleClick);
            root.addEventListener('input', event => {
                if (!event.target.matches('.story-input input')) return;
                storyText = event.target.value;
                root.querySelector('[data-spire-action="story-custom"]').disabled = !storyText.trim();
            });
            root.addEventListener('keydown', event => {
                if (!event.target.matches('.story-input input')) return;
                event.stopPropagation();
                if (event.key === 'Enter' && !event.isComposing) root.querySelector('[data-spire-action="story-custom"]').click();
            });
            doc.documentElement.appendChild(root);
        }
        // 首次回放期间仍由来源面板显示过场，不让空白或上次的地图提前盖住它。
        if (!isOpen()) root.style.visibility = 'hidden';
        root.dataset.open = '1';
        let result;
        try {
            result = await refresh(opts);
        } catch {
            result = { ok: false, reason: 'replay-unavailable', message: '尖塔地图载入失败' };
        }
        if (!result.ok && result.reason !== 'superseded') close();
        if (result.ok && exp?.pendingStory && !exp.pendingAmbush && !state.gameOver?.gameOver) await enterStory();
        return result;
    }

    function destroy() {
        destroyed = true;
        close();
        global.removeEventListener?.('resize', focusChosenNode);
        root?.removeEventListener('click', handleClick);
        root?.remove();
        root = null;
    }
    return { open, close, refresh, rally, destroy, isOpen };
}
