import { canAffordRadioChoice, listAwayAlerts, listPendingRadioCalls, radioChoiceCosts } from '../../survival/radio-engine.js';
import { getResourceDefsMap } from '../../survival/camp-resources.js';
import { escapeHtml as esc } from './expedition-panel.js';

export const RADIO_PANEL_STYLE_ID = 'igs-survival-radio-panel-style';
const ROOT = 'igs-survival-radio-panel';
const CSS = `
#${ROOT} {
  position:fixed; inset:0; z-index:2147483075; pointer-events:none; isolation:isolate; color-scheme:dark;
  --song:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;
  --line:linear-gradient(90deg,transparent,#cac9c524 18%,#cac9c532 50%,#cac9c524 82%,transparent);
  --accent:linear-gradient(90deg,transparent,#cac9c552 20%,#eceae490 65%,transparent);
  color:#eceae4; font:14px/1.55 var(--song); letter-spacing:.12em; text-shadow:0 2px 14px #000;
}
#${ROOT} * {box-sizing:border-box; margin:0; padding:0; min-width:0}
#${ROOT} button, #${ROOT} input {appearance:none; border:0; border-radius:0; box-shadow:none; background:none; color:inherit; font:inherit; letter-spacing:inherit; text-shadow:inherit}
#${ROOT} button {cursor:pointer; min-height:38px}
#${ROOT} button:disabled {opacity:.45; cursor:default}
#${ROOT} button:enabled:hover, #${ROOT} button:focus-visible {color:#eceae4; text-shadow:0 0 14px #eceae470}
#${ROOT} button:focus-visible {outline:none; box-shadow:0 0 12px #eceae428}
#${ROOT} .bulletin .origin {color:#d96b6b}
#${ROOT} .bulletin .impact {word-break:keep-all}
#${ROOT} .bulletin .actions button {padding-inline:clamp(8px,4vw,26px); white-space:nowrap}
#${ROOT} .strip, #${ROOT} .notice {position:absolute; right:2.5vw; top:max(22px,env(safe-area-inset-top)); max-width:95vw; display:flex; align-items:center; gap:16px; padding:4px 20px;
  background:var(--accent) top/100% 1px no-repeat,var(--line) bottom/100% 1px no-repeat,linear-gradient(90deg,#19191933,#191919ef 14%,#191919ef 86%,#19191947);
  font-size:13px; color:#eceae4e0; pointer-events:auto; animation:igsIncomingBreath 3.2s ease-in-out infinite}
#${ROOT} .strip {top:max(78px,env(safe-area-inset-top)); pointer-events:none}
#${ROOT} .strip button {pointer-events:auto}
#${ROOT} .notice {pointer-events:none; top:auto; right:50%; transform:translateX(50%); bottom:10%; padding:14px 28px; width:max-content; overflow-wrap:anywhere; animation:none}
#${ROOT} .mini {width:44px; height:16px; flex:none; filter:drop-shadow(0 0 5px #eceae455)}
#${ROOT} svg path {transform-origin:center; vector-effect:non-scaling-stroke}
#${ROOT} .mini path {animation:igsIncomingPulse 1.8s ease-in-out infinite}
#${ROOT} .caller, #${ROOT} .origin {white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
#${ROOT} .channel, #${ROOT} .mhz {font:12.5px Bahnschrift,"Cascadia Mono",monospace; color:#cac9c5da; letter-spacing:.18em; white-space:nowrap}
#${ROOT} .strip button {flex:none; color:#eceae4; letter-spacing:.22em; font-size:15px; background:var(--accent) 50% 90%/100% 1px no-repeat}
#${ROOT} .curtain {position:absolute; inset:0; pointer-events:auto; overflow:auto; overscroll-behavior:contain;
  backdrop-filter:blur(4px) saturate(.28); background:radial-gradient(ellipse at 50% 36%,#272727f5,#121212e8 66%,#101010bc)}
#${ROOT} .curtain::before {content:''; position:fixed; inset:0; pointer-events:none; background:repeating-linear-gradient(0deg,#cac9c508 0 1px,transparent 1px 3px); mask-image:radial-gradient(ellipse 80% 78%,#000 36%,#0003); animation:igsScanDrift 11s linear infinite}
#${ROOT} .curtain::-webkit-scrollbar {width:4px; height:4px}
#${ROOT} .curtain::-webkit-scrollbar-track {background:transparent}
#${ROOT} .curtain::-webkit-scrollbar-thumb {background:#cac9c538; border-radius:4px}
@supports not selector(::-webkit-scrollbar) {
  #${ROOT} .curtain {scrollbar-width:thin; scrollbar-color:#cac9c538 transparent}
}
#${ROOT} .shell {position:relative; width:min(880px,92%); margin:clamp(20px,6vh,62px) auto 32px}
#${ROOT} .freq {display:grid; grid-template-columns:1fr auto 1fr; gap:12px; align-items:center; background:var(--line) top/100% 1px no-repeat; padding:14px 8px 10px; color:#eceae4e0; letter-spacing:.24em}
#${ROOT} .ticks {display:inline-flex; align-items:end; gap:4px; margin-left:14px}
#${ROOT} .ticks i {width:1px; height:5px; background:currentColor; box-shadow:0 0 6px #cac9c572}
#${ROOT} .ticks i:nth-child(2) {height:8px}
#${ROOT} .ticks i:nth-child(3) {height:11px}
#${ROOT} .wave {display:block; width:100%; height:36px; overflow:hidden}
#${ROOT} .primary {animation:igsRadioWaveBreath 4.2s ease-in-out infinite}
#${ROOT} .ghost {animation:igsRadioWaveDrift 6.5s ease-in-out infinite}
#${ROOT} .weak .primary {animation:igsRadioWaveJitter 3.4s ease-in-out infinite}
#${ROOT} .weak .ghost {animation:igsRadioWaveBreak 4.8s steps(4,end) infinite}
#${ROOT} .transmission {display:grid; grid-template-columns:212px 1fr; gap:36px; align-items:center; padding:22px 8px 20px; background:var(--line) bottom/100% 1px no-repeat}
#${ROOT} figure {text-align:center}
#${ROOT} .portrait {position:relative; width:100%; max-width:246px; aspect-ratio:246/206; margin:auto; overflow:hidden;
  mask-image:radial-gradient(ellipse 66% 74%,#000 42%,#000a 66%,transparent 97%),linear-gradient(90deg,transparent,#000 18% 82%,transparent),linear-gradient(transparent,#000 10% 74%,transparent); mask-composite:intersect}
#${ROOT} .portrait img {position:absolute; inset:2px 3% auto; width:94%; height:100%; object-fit:cover; object-position:top center; filter:saturate(.32) contrast(1.12) brightness(.76) hue-rotate(-6deg); opacity:.94}
#${ROOT} .portrait img:nth-child(2) {clip-path:inset(37% 0 56.5%); animation:igsSliceA 5.8s steps(2,end) infinite; filter:saturate(.26) contrast(1.24) brightness(.88) drop-shadow(-2px 0 #cac9c585) drop-shadow(2px 0 #eceae457)}
#${ROOT} .portrait img:nth-child(3) {clip-path:inset(66% 0 30%); animation:igsSliceB 7.3s steps(2,end) infinite}
#${ROOT} .weak .portrait img:nth-child(2) {clip-path:inset(21% 0 72%); animation-duration:4.6s}
#${ROOT} .weak .portrait img:nth-child(3) {clip-path:inset(58% 0 34%); animation-duration:5.9s}
#${ROOT} .portrait::after {content:''; position:absolute; inset:0; background:var(--accent) 50% 43%/80% 1px no-repeat,repeating-linear-gradient(0deg,#19191957 0 1px,transparent 1px 3px),radial-gradient(ellipse 68% 68% at 50% 42%,#cac9c50f,#19191985),linear-gradient(#19191957,transparent 14% 68%,#191919f0)}
#${ROOT} figcaption {margin-top:6px; font:600 19.5px var(--song); letter-spacing:.22em}
#${ROOT} .dialogue {padding-right:12px; font:18.5px/2.08 var(--song); color:#eceae4ef; letter-spacing:.05em; overflow-wrap:anywhere}
#${ROOT} .dialogue em {color:#eceae490; letter-spacing:.11em; text-shadow:-1.5px 0 #cac9c54d,1.5px 0 #eceae438}
#${ROOT} .choices {display:grid; gap:10px; margin-top:18px}
#${ROOT} .choice {display:flex; align-items:baseline; justify-content:space-between; gap:20px; padding:15px 26px; text-align:left; font:500 17px/1.5 var(--song); color:#eceae4ce;
  background:var(--line) top/100% 1px no-repeat,var(--line) bottom/100% 1px no-repeat,linear-gradient(90deg,transparent,#19191980 14% 86%,transparent)}
#${ROOT} .choice:enabled:is(:hover,:focus-visible) {--line:var(--accent); color:#eceae4}
#${ROOT} .cost {font-size:13px; color:#cac9c5bf; letter-spacing:.08em; overflow-wrap:anywhere}
#${ROOT} footer {margin:24px 26px 0; display:grid; grid-template-columns:1fr auto; gap:12px 32px; align-items:end}
#${ROOT} input {width:100%; padding:8px 0 10px; outline:none; font-size:15px; background:linear-gradient(90deg,#eceae494,#eceae43d 68%,transparent) bottom/100% 1px no-repeat}
#${ROOT} input::placeholder {color:#cac9c596}
#${ROOT} input:focus {background-image:linear-gradient(90deg,#eceae4ae,transparent)}
#${ROOT} .reply {font-size:17.5px; letter-spacing:.24em; padding-bottom:7px; text-align:right; min-width:68px; background:linear-gradient(270deg,#eceae4db,transparent) bottom/100% 1px no-repeat}
#${ROOT} .hang {grid-column:2; text-align:right; font-size:13px; color:#cac9c5ab; letter-spacing:.22em}
#${ROOT} .subject {font:600 22px/1.5 var(--song); margin-bottom:10px; letter-spacing:.12em; overflow-wrap:anywhere}
#${ROOT} .response {display:grid; align-items:center; outline:none}
#${ROOT} .response .shell {width:min(620px,90%); margin:24px auto; text-align:center; padding:20px 0; background:var(--line) bottom/100% 1px no-repeat}
#${ROOT} .response .subject {margin:22px 0 14px; font-size:24px}
#${ROOT} .response p {margin:14px auto; max-width:36em; line-height:1.95; font-size:16px; white-space:pre-line; text-wrap:balance; letter-spacing:.06em; overflow-wrap:anywhere}
#${ROOT} .response .impact {font:15px/1.75 system-ui,sans-serif; color:#cac9c5; letter-spacing:.07em}
#${ROOT} .actions {display:flex; gap:24px; justify-content:center; padding:18px 0 10px}
#${ROOT} .actions button {padding:6px 26px; font-size:16px; background:var(--accent) bottom/100% 1px no-repeat}
#${ROOT} .actions button+button {color:#cac9c5; background-image:var(--line)}
@keyframes igsScanDrift {to {background-position:0 36px}}
@keyframes igsIncomingBreath {0%,100% {opacity:.94} 50% {opacity:1}}
@keyframes igsIncomingPulse {0%,100% {transform:scaleY(.86); opacity:.84} 50% {transform:scaleY(1.22); opacity:1}}
@keyframes igsRadioWaveBreath {0%,100% {transform:scaleY(1); opacity:.9} 50% {transform:scaleY(1.2); opacity:1}}
@keyframes igsRadioWaveJitter {0%,100% {transform:scaleY(1); opacity:.92} 45% {transform:scaleY(1.24); opacity:1} 72% {transform:scaleY(.86); opacity:.68}}
@keyframes igsRadioWaveDrift {0%,100% {transform:scaleY(.92); opacity:.36} 50% {transform:translateX(7px) scaleY(1.14); opacity:.52}}
@keyframes igsRadioWaveBreak {0%,100% {transform:translateX(0); opacity:.42} 50% {transform:translateX(6px); opacity:.24}}
@keyframes igsSliceA {0%,92%,100% {transform:translateX(7px); opacity:.74} 94% {transform:translateX(12px); opacity:.88} 96% {transform:translateX(-3px); opacity:.46}}
@keyframes igsSliceB {0%,88%,100% {transform:translateX(-4.5px); opacity:.56} 91% {transform:translateX(-9px); opacity:.76}}
@media (max-width: 760px) {
  #${ROOT} .strip {top:max(82px,env(safe-area-inset-top)); gap:8px; padding:2px 10px; letter-spacing:.04em}
  #${ROOT} .mhz {font-size:11px; letter-spacing:.04em}
  #${ROOT} .mini {width:32px}
  #${ROOT} .shell {margin:max(16px,env(safe-area-inset-top)) auto max(16px,env(safe-area-inset-bottom))}
  #${ROOT} .freq {padding:12px 0 4px; font-size:12px; letter-spacing:.05em; gap:4px}
  #${ROOT} .channel {font-size:11px; letter-spacing:.05em}
  #${ROOT} .ticks {margin-left:6px}
  #${ROOT} .wave {height:26px}
  #${ROOT} .transmission {grid-template-columns:1fr; gap:14px; padding:8px 6px 16px}
  #${ROOT} .portrait {width:min(36vw,16vh)}
  #${ROOT} figcaption {font-size:17px}
  #${ROOT} .subject {font-size:18px; margin-bottom:6px}
  #${ROOT} .dialogue {font-size:15px; line-height:1.9; padding:0}
  #${ROOT} .choices {gap:6px; margin-top:12px}
  #${ROOT} .choice {padding:12px; font-size:15px; flex-direction:column; gap:4px; letter-spacing:.06em}
  #${ROOT} .cost {font-size:12px}
  #${ROOT} footer {margin:12px; gap:6px 16px}
  #${ROOT} input {font-size:16px}
}
@media (prefers-reduced-motion: reduce) {#${ROOT} *, #${ROOT} *::before {animation:none !important}}
`;

const MINI = `<svg class="mini" viewBox="0 0 44 16" fill="none" aria-hidden="true">
  <path stroke="#eceae4" stroke-width="1" d="M0 8 L7 8 C9 8 10 4 12 4 S15 12 17 12 S20 2 22 2 S25 14 27 14 S30 5 32 5 S35 10 37 8 L44 8"/></svg>`;

const TRACKS = {
    strong: [
        `M 38 18 Q 158 18, 182 18 C 191 18, 195 15, 201 15 C 207 15, 211 21, 217 21 C 223 21, 227 17, 235 18
        L 296 18 C 306 18, 310 12, 317 12 C 324 12, 328 24, 335 24 C 342 24, 346 14, 352 14 C 358 14, 363 20, 370 18
        L 406 18 C 414 18, 418 8, 426 8 C 434 8, 438 28, 446 28 C 454 28, 458 10, 466 10 C 474 10, 478 27, 486 27
        C 494 27, 498 6, 506 6 C 514 6, 518 29, 526 29 C 534 29, 538 12, 546 12 C 554 12, 560 22, 570 18
        L 638 18 C 646 18, 651 13, 658 13 C 665 13, 670 22, 677 22 C 684 22, 690 17, 700 18 L 942 18`,
        `M 16 18 L 132 18
        C 138 18, 141 16.5, 145 16.5 C 149 16.5, 152 19.8, 156 19.8 C 160 19.8, 164 17.5, 170 18
        L 228 18 C 234 18, 237 13.5, 241 13.5 C 245 13.5, 248 22.5, 252 22.5 C 256 22.5, 260 15, 264 15 C 268 15, 272 20.5, 278 18
        L 326 18 C 331 18, 334 11, 338 11 C 342 11, 345 24.5, 349 24.5 C 353 24.5, 356 12.5, 360 12.5 C 364 12.5, 368 22, 373 22 C 378 22, 382 17, 388 18
        L 404 18 C 409 18, 412 9, 416 9 C 420 9, 423 27.5, 427 27.5 C 431 27.5, 434 6.5, 438 6.5 C 442 6.5, 445 29.5, 449 29.5
        C 453 29.5, 456 11, 460 11 C 464 11, 467 25.5, 471 25.5 C 475 25.5, 478 4, 482 4 C 486 4, 489 32.5, 493 32.5
        C 497 32.5, 500 5.5, 504 5.5 C 508 5.5, 511 29.5, 515 29.5 C 519 29.5, 522 10.5, 526 10.5 C 530 10.5, 533 26, 537 26
        C 541 26, 544 13, 548 13 C 552 13, 556 22.5, 561 22.5 C 566 22.5, 570 16.5, 576 18
        L 610 18 C 615 18, 618 12.5, 622 12.5 C 626 12.5, 629 23.5, 633 23.5 C 637 23.5, 640 14, 644 14 C 648 14, 652 21, 657 18
        L 712 18 C 717 18, 720 15, 724 15 C 728 15, 731 21, 735 21 C 739 21, 743 17, 750 18
        L 828 18 C 833 18, 836 16.8, 840 16.8 C 844 16.8, 848 19.2, 853 18 L 964 18`,
    ],
    weak: [
        `M 46 18 L 142 18 C 147 18, 150 11, 154 11 C 158 11, 161 25, 165 25 C 169 25, 173 16, 180 18
        M 238 18 C 243 18, 246 9, 250 9 C 254 9, 257 27, 261 27 C 265 27, 269 13, 275 18 L 310 18
        M 348 18 C 352 18, 356 7, 360 7 C 364 7, 368 29, 372 29 C 376 29, 380 14, 386 18
        M 424 18 C 428 18, 432 5, 436 5 C 440 5, 444 31, 448 31 C 452 31, 456 8, 460 8 C 464 8, 468 29, 472 29
        C 476 29, 480 4, 484 4 C 488 4, 492 32, 496 32 C 500 32, 504 9, 508 9 C 512 9, 516 26, 522 18
        M 600 18 C 605 18, 609 10, 613 10 C 617 10, 621 26, 625 26 C 629 26, 634 15, 642 18
        L 732 18 C 737 18, 741 12, 745 12 C 749 12, 753 24, 758 18 L 932 18`,
        `M 22 18 L 112 18
        C 116 18, 118 12, 122 12 C 126 12, 128 24, 132 24 C 136 24, 139 10, 143 10 C 147 10, 150 25, 154 18 L 190 18
        M 212 18 C 216 18, 219 10, 223 10 C 227 10, 230 27, 234 27 C 238 27, 241 8, 245 8 C 249 8, 252 26, 257 18 L 298 18
        C 302 18, 305 9, 309 9 C 313 9, 316 28, 320 28 C 324 28, 327 6, 331 6 C 335 6, 338 27, 343 18
        M 374 18 C 378 18, 382 10, 386 10 C 390 10, 393 26, 397 26 C 401 26, 404 6, 408 6 C 412 6, 415 30, 419 30
        C 423 30, 426 11, 430 11 C 434 11, 437 26, 441 26 C 445 26, 448 3.5, 452 3.5 C 456 3.5, 459 32.5, 463 32.5
        C 467 32.5, 470 8, 474 8 C 478 8, 481 29, 485 29 C 489 29, 492 2, 496 2 C 500 2, 503 34, 507 34
        C 511 34, 514 7, 518 7 C 522 7, 525 29, 529 29 C 533 29, 536 11, 540 11 C 544 11, 548 24, 553 18
        M 584 18 C 588 18, 592 10, 596 10 C 600 10, 603 26, 607 26 C 611 26, 614 8.5, 618 8.5 C 622 8.5, 626 25, 632 18
        L 696 18 C 700 18, 703 11, 707 11 C 711 11, 714 25, 718 25 C 722 25, 726 14, 732 18 L 792 18
        M 818 18 C 822 18, 826 14, 830 14 C 834 14, 838 22, 843 18 L 958 18`,
    ],
};

export function waveform(weak) {
    const [ghost, primary] = weak ? TRACKS.weak : TRACKS.strong;
    const accent = '#eceae4';
    return `<svg class="wave" viewBox="0 0 980 36" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <defs><linearGradient id="igsRadioSilver">
        <stop stop-color="#cac9c5" stop-opacity="0"/><stop offset="36%" stop-color="#eceae4" stop-opacity=".88"/>
        <stop offset="50%" stop-color="${accent}"/><stop offset="64%" stop-color="#eceae4" stop-opacity=".88"/>
        <stop offset="100%" stop-color="#cac9c5" stop-opacity="0"/></linearGradient></defs>
      <path class="ghost" stroke="${accent}" stroke-opacity=".46" stroke-width="1" d="${ghost}"/>
      <path class="primary" stroke="url(#igsRadioSilver)" stroke-width="1" d="${primary}"/></svg>`;
}

function choices(call, camp, config) {
    const defs = getResourceDefsMap(config);
    return call.choices.map(c => {
        const cost = Object.entries(radioChoiceCosts(camp, c))
            .map(([key, n]) => `${defs.get(key)?.name || key} −${n}`).join(' · ');
        return `<button type="button" class="choice" data-radio-choice="${esc(c.id)}" ${canAffordRadioChoice(camp, c) ? '' : 'disabled'}>
          ${esc(c.text)}${cost ? `<span class="cost">${esc(cost)}</span>` : ''}</button>`;
    }).join('');
}

function curtain(call, camp, portrait, config) {
    const weak = call.signal === 1;
    const image = portrait ? `<img src="${esc(portrait)}" alt="">` : '';
    return `<section data-radio-open="1" class="curtain${weak ? ' weak' : ''}" role="dialog" aria-modal="true" aria-labelledby="igs-radio-name">
      <div class="shell"><header><div class="freq"><span class="origin">${esc(call.source)}</span>
        <span class="channel">${esc(call.channel)} · ${esc(call.freq)}<span class="ticks" aria-hidden="true">${'<i></i>'.repeat(call.signal)}</span></span>
      </div>${waveform(weak)}</header>
      <div class="transmission"><figure><div class="portrait">${image.repeat(3)}</div>
        <figcaption id="igs-radio-name" data-radio-name>${esc(call.speakerName)}</figcaption></figure>
        <div><h2 class="subject">${esc(call.title)}</h2><p class="dialogue"><em>${weak ? '……滋啦……' : '……滋……'}</em>${esc(call.message)}</p></div></div>
      <div class="choices">${choices(call, camp, config)}</div>
      <footer><input type="text" maxlength="400" aria-label="回复" placeholder="回复…" autocomplete="off">
        <button type="button" class="reply" data-radio-action="reply">回复</button>
        <button type="button" class="hang" data-radio-action="hang">挂断</button></footer></div></section>`;
}

function responseWindow(call, phase, failure) {
    const result = phase === 'result';
    const failed = phase === 'failed';
    const title = result ? call.title : failed ? '推演中断' : '等待回电…';
    const text = result ? call.resolutionText : failed ? failure : `${call.speakerName} 正在回应你的指令。`;
    return `<section class="curtain response" data-radio-${phase}="1" data-radio-context="${call.context}" role="dialog" aria-modal="true" aria-labelledby="igs-radio-title" tabindex="-1">
      <div class="shell"><header><div class="freq"><span class="origin">${esc(call.source)}</span>
        <span class="channel">${esc(call.channel)} · ${esc(call.freq)}</span><span class="caller">${esc(call.speakerName)}</span></div>
        ${waveform(call.signal === 1)}</header><h2 id="igs-radio-title" class="subject">${esc(title)}</h2>
        <p role="status">${esc(text)}</p>${result && call.impactText ? `<p class="impact">${esc(call.impactText)}</p>` : ''}
        ${result ? '<div class="actions"><button type="button" data-radio-action="hang">收起</button></div>' : ''}
        ${failed ? '<div class="actions"><button type="button" data-radio-action="retry">重试</button><button type="button" data-radio-action="abandon">放弃</button></div>' : ''}
      </div></section>`;
}

function bulletinWindow(item, error, busy) {
    const { facts, call, awayBrief } = item;
    const title = facts ? facts.enemy : item.checkResult.tierLabel;
    const status = facts ? `${facts.slots} 时段后抵达 · 留守 ${facts.defenders} 人 · 防线 ${facts.defense}`
        : awayBrief.replace(`」· ${title}`, '」').replaceAll('。', '\n');
    const disabled = busy ? 'disabled' : '';
    return `<section class="curtain response bulletin" data-radio-bulletin="${facts ? 'alert' : 'result'}" role="dialog" aria-modal="true" aria-labelledby="igs-radio-title" tabindex="-1">
      <div class="shell"><header><div class="freq"><span class="origin">${facts ? '据点告急' : '留守简报'}</span>
        <span class="channel">CH-04 · 142.85 MHz</span><span class="caller">${esc(call?.speakerName || '')}</span></div>
        ${waveform(false)}</header><h2 id="igs-radio-title" class="subject">${esc(title)}</h2>
        <p class="impact">${esc(status)}</p>
        ${call ? `<p>${esc(call.message)}</p>` : ''}
        ${error ? `<p role="alert">${esc(error)}</p>` : ''}
        <div class="actions">${facts ? `<button type="button" data-radio-action="rally" ${disabled}>立即回援</button>` : ''}
          <button type="button" data-radio-action="hang" ${disabled}>${facts ? '继续探索' : '收起'}</button></div>
      </div></section>`;
}

export function createRadioPanel({ global = globalThis.window || globalThis, onRespond, onRally, spriteProvider } = {}) {
    const doc = global.document;
    let root, style, view, current, noticeTimer, sending, config, failure, retryOp, resolved;
    let opened = false, destroyed = false;
    let bulletin, channel, rallying, rallyError, scopeKey;
    const dismissed = new Set();

    function mount() {
        if (root) return;
        if (!doc.getElementById(RADIO_PANEL_STYLE_ID)) {
            style = doc.createElement('style');
            style.id = RADIO_PANEL_STYLE_ID;
            style.textContent = CSS;
            doc.head.appendChild(style);
        }
        root = doc.createElement('div');
        root.id = ROOT;
        root.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            if (button.dataset.radioAction === 'answer') openCall(current.id);
            else if (button.dataset.radioAction === 'rally') void rally();
            else if (button.dataset.radioAction === 'hang') close();
            else if (button.dataset.radioAction === 'abandon') openCall(current.id);
            else if (button.dataset.radioAction === 'retry') void respond(retryOp);
            else void sendInput(button.dataset.radioChoice);
        });
        root.addEventListener('keydown', event => {
            if (!opened) return;
            event.stopPropagation();
            if (event.isComposing) return;
            if (event.key === 'Tab') {
                const controls = root.querySelectorAll('button:enabled,input:enabled');
                const first = controls[0], last = controls[controls.length - 1];
                if (event.target === (event.shiftKey ? first : last)) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                }
            }
            if (event.key === 'Escape') close();
            if (event.key === 'Enter' && event.target.matches('input')) {
                event.preventDefault();
                void sendInput();
            }
        });
        doc.documentElement.appendChild(root);
    }

    function render() {
        if (bulletin) {
            mount();
            root.innerHTML = bulletinWindow(bulletin, rallyError, rallying);
            root.querySelector('[role=dialog]').focus({ preventScroll: true });
            return;
        }
        if (resolved || failure || sending?.customReply) {
            const phase = resolved ? 'result' : failure ? 'failed' : 'waiting';
            root.innerHTML = responseWindow(resolved || current, phase, failure);
            root.querySelector(phase === 'waiting' ? '[role=dialog]' : 'button').focus({ preventScroll: true });
            return;
        }
        if (!current) { root?.replaceChildren(); return; }
        mount();
        if (!opened) {
            root.innerHTML = `<aside class="strip" data-radio-alert="1">${MINI}<span class="caller">${esc(current.source)} · ${esc(current.speakerName)}</span>
              <span class="mhz">${esc(current.freq)}</span><button type="button" data-radio-action="answer">接听</button></aside>`;
            return;
        }
        const member = view.survivors.byId[current.speakerId];
        const resolve = spriteProvider?.resolveSync?.bind(spriteProvider) || global.__IGS_SURVIVAL_SPRITE_RESOLVE__;
        const sprite = resolve?.(current.speakerName, '平和', { survivor: member });
        const portrait = (sprite?.source !== 'silhouette' && sprite?.url) || member?.portraitUrl || sprite?.url;
        root.innerHTML = curtain(current, view.camp, portrait, config);
        const stage = root.querySelector('.portrait');
        if ((!portrait || sprite?.source === 'silhouette') && spriteProvider?.resolveAsync) {
            void Promise.resolve(spriteProvider.resolveAsync(current.speakerName, '平和', { survivor: member })).then(res => {
                if (stage.isConnected && res?.url && res.source !== 'silhouette') stage.innerHTML = `<img src="${esc(res.url)}" alt="">`.repeat(3);
            }).catch(() => {});
        }
        updateControls();
        root.querySelector('button:enabled')?.focus({ preventScroll: true });
    }

    function updateControls() {
        if (!opened || resolved || failure || sending?.customReply) return;
        const busy = Boolean(sending);
        root.querySelector('input').disabled = busy;
        root.querySelector('.reply').disabled = busy;
        root.querySelectorAll('.choice').forEach((button, i) => {
            button.disabled = busy || !canAffordRadioChoice(view.camp, current.choices[i]);
        });
    }

    function sendInput(choiceId) {
        const customReply = root.querySelector('input').value.trim();
        if (sending || (!choiceId && !customReply)) return;
        return respond({ v: 1, op: 'radio-respond', callId: current.id, ...(choiceId ? { choiceId } : { customReply }) });
    }

    async function respond(op) {
        const call = current;
        sending = op;
        failure = retryOp = null;
        if (op.customReply) render();
        else updateControls();
        let result;
        try {
            result = await onRespond?.(op, call);
        } catch (error) {
            console.warn('[IGS Survival] radio reply failed', error);
        }
        if (destroyed || sending !== op) return;
        sending = null;
        if (result?.ok && result.preview) sync(result, call.context);
        else {
            retryOp = op;
            failure = result?.reason === 'radio-insufficient-resources' ? '物资不足，指令未执行。'
                : result?.reason === 'radio-reply-failed' ? '未能收到完整回电。' : '未能确认行动结果，尚未结算。';
            render();
        }
    }

    async function rally() {
        if (rallying || !bulletin?.facts) return;
        const item = rallying = bulletin;
        rallyError = null;
        render();
        try {
            const result = await onRally(item);
            if (rallying !== item || destroyed) return;
            rallying = null;
            if (result.ok) close();
            else {
                rallyError = result.message || '撤离受阻，请重试';
                render();
            }
        } catch (error) {
            if (rallying !== item || destroyed) return;
            rallying = null;
            rallyError = error.message;
            render();
        }
    }

    function syncBulletin(context) {
        const active = context && !view?.gameOver?.gameOver;
        const last = view?.threat?.lastResolution;
        const items = active ? listAwayAlerts(view) : [];
        if (active && last?.awayBrief) items.push(last);
        const next = items.find(item => !dismissed.has(item.id + (item.facts ? ':alert' : ':result')));
        if (next) {
            const exp = view.expeditions?.byId?.[next.expId];
            if (exp?.spire && (exp.pendingEncounter || exp.pendingAmbush)) return false;
            const same = bulletin?.id === next.id && Boolean(bulletin.facts) === Boolean(next.facts);
            if (same && bulletin.call?.message === next.call?.message && bulletin.facts?.slots === next.facts?.slots
                && bulletin.facts?.defenders === next.facts?.defenders && bulletin.facts?.defense === next.facts?.defense
                && bulletin.facts?.enemy === next.facts?.enemy) return true;
            if (!same) rallyError = rallying = null;
            bulletin = next;
            opened = true;
            render();
            return true;
        }
        return false;
    }

    function sync(next, context, scope = scopeKey) {
        if (destroyed || !doc?.body || next?.pendingReadError || next?.ok === false) return;
        const snapshot = next?.preview || next;
        if (!view || !snapshot || scopeKey !== scope) {
            dismissed.clear();
            // 初次载入只建立本作用域的结算基线；尚未抵达的告急仍须立即显示。
            const baseline = snapshot?.threat?.lastResolution?.id;
            if (baseline) dismissed.add(`${baseline}:result`);
            rallying = rallyError = null;
            scopeKey = scope;
        }
        channel = context;
        if (context !== 'camp') {
            clearTimeout(noticeTimer);
            root?.querySelector('.notice')?.remove();
        }
        view = snapshot;
        config = next?.config || (next ? config : null);
        if (!sending && (!opened || bulletin) && syncBulletin(context)) return;
        if (bulletin) {
            bulletin = rallying = rallyError = null;
            opened = false;
            render();
        }
        if (resolved) {
            const live = view?.radioCalls?.byId[resolved.id];
            if (context === resolved.context && live?.status === 'resolved' && live.expId === resolved.expId) return;
            resolved = null;
            opened = false;
            root.replaceChildren();
        }
        const previous = current;
        const pending = context && !view?.gameOver?.gameOver ? listPendingRadioCalls(view, context) : [];
        current = pending.find(c => c.id === previous?.id) || pending[0];
        if (current && current.id === previous?.id && current.expId === previous.expId && current.message === previous.message) {
            updateControls(); // 保留正在输入的口令、焦点与滚动位置。
            return;
        }
        if (!previous && !current && context) return;
        sending = failure = retryOp = null;
        const done = previous && view?.radioCalls?.byId[previous.id];
        if (opened && done?.status === 'resolved' && done.context === context && done.expId === previous.expId) {
            resolved = done;
            render();
            return;
        }
        opened = false;
        render();
        if (context === 'camp' && done?.resolutionText && done.context === context && done.expId === previous.expId) {
            const notice = doc.createElement('div');
            notice.className = 'notice';
            notice.setAttribute('role', 'status');
            notice.textContent = `${done.speakerName}：${done.resolutionText}`;
            root.appendChild(notice);
            clearTimeout(noticeTimer);
            noticeTimer = setTimeout(() => notice.remove(), 4800);
        }
    }

    function openCall(callId) {
        if (bulletin || !current || current.id !== callId) return { ok: false, reason: 'radio-not-pending' };
        failure = retryOp = null;
        opened = true;
        render();
        return { ok: true };
    }
    function close() {
        if (sending || rallying) return;
        if (bulletin) {
            dismissed.add(bulletin.id + (bulletin.facts ? ':alert' : ':result'));
            sync(view, channel);
            return;
        }
        resolved = failure = retryOp = null;
        opened = false;
        if (syncBulletin(channel)) return;
        render();
        root?.querySelector('button')?.focus({ preventScroll: true });
    }
    function destroy() {
        destroyed = true;
        opened = false;
        view = current = null;
        clearTimeout(noticeTimer);
        root?.remove();
        style?.remove();
    }
    return { sync, openCall, close, destroy, isOpen: () => opened };
}
