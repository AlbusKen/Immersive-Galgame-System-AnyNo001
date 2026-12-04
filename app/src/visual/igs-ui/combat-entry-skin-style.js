// 开战入口卡、日常挑战入口、返回战斗、亲密对决发起、准备中、阻断提示、入场白闪的取色取形（仅初始方案 initial）。
// 入口卡在阅读器层（#igs-combat-entry，data-combat-skin），其余在面板根（data-igs-combat-skin），共用同一组变量：
// --ce-bg 底色、--ce-ink 主字、--ce-acc 强调色、--ce-on 强调色上的字色、--ce-font 字体、--ce-r 卡片圆角、--ce-br 按钮圆角、--ce-flash 入场白闪色。
const SANS = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
const INITIAL = Object.freeze({ bg: '#1c1c1e', ink: '#f4f2ec', acc: '#f2d49b', on: '#1c1c1e', font: SANS, r: '6px', br: '4px', flash: '#ffffff' });
const VAR_RULES = `#igs-combat-entry[data-combat-skin="initial"],#igs-combat-resume[data-combat-skin="initial"],#igs-combat-launch[data-combat-skin="initial"],#igs-combat-panel[data-igs-combat-skin="initial"]{--ce-bg:${INITIAL.bg};--ce-ink:${INITIAL.ink};--ce-acc:${INITIAL.acc};--ce-on:${INITIAL.on};--ce-font:${INITIAL.font};--ce-r:${INITIAL.r};--ce-br:${INITIAL.br};--ce-flash:${INITIAL.flash};}`;

const P = '#igs-combat-panel';
const E = '#igs-combat-entry';
const R = '#igs-combat-resume';
const L = '#igs-combat-launch';


export const COMBAT_ENTRY_SKIN_STYLE_TEXT = `
${VAR_RULES}
/* 「返回战斗 / 返回挑战」小标签 */
${E}{max-width:92vw;}
${R}{position:absolute;right:16px;bottom:calc(24px + var(--igs-dialog-h,160px) + var(--igs-toolbar-h,50px) + 12px);z-index:7;max-width:calc(100% - 32px);pointer-events:auto;animation:igs-combat-resume-in .24s ease-out both;}
#igs-overlay.igs-toolbar-top ${R}{bottom:calc(24px + var(--igs-dialog-h,160px) + 12px);}
#igs-overlay.igs-floating ${R}{bottom:calc(14px + var(--igs-dialog-h,160px) + var(--igs-toolbar-h,50px) + 10px);}
#igs-overlay.igs-floating.igs-toolbar-top ${R}{bottom:calc(14px + var(--igs-dialog-h,160px) + 10px);}
/* 漫画模式：对话框收成底部输入条，按钮落在输入条上方；窄屏阅读：贴在底部输入框上方，log 列表底边让出按钮的位置 */
#igs-overlay[data-igs-comic] ${R}{bottom:calc(18px + var(--igs-comic-controls-h,56px) + 12px)!important;}
#igs-overlay[data-igs-log-reader="on"] ${R}{right:var(--igs-log-edge)!important;bottom:calc(var(--igs-log-foot) + 10px)!important;}
#igs-overlay[data-igs-log-reader="on"]:has(${R}) #igs-log .igs-log-scroll{bottom:calc(var(--igs-log-foot) + 60px);}
#igs-overlay:is(.igs-record-screen-open,.igs-turn-index-open,[data-igs-combat-open],[data-igs-cg-only="1"],:has(.igs-live-phone)) ${R}{display:none;}
${R} .igs-combat-entry-btn{transition:transform .12s ease;}
${R} .igs-combat-entry-btn:active{transform:translateY(2px);}
@keyframes igs-combat-resume-in{from{opacity:0;}to{opacity:1;}}
#igs-overlay[data-igs-quality="low"] ${R}{animation:none;}
#igs-overlay[data-igs-quality="low"] ${R} .igs-combat-entry-btn{transition:none;}
@media(prefers-reduced-motion:reduce){${R}{animation:none;}${R} .igs-combat-entry-btn{transition:none;}}
${E} .igs-combat-entry-return,${R} .igs-combat-entry-return{display:inline-flex;min-width:0;max-width:100%;box-sizing:border-box;padding:6px 20px;font-size:13px;font-weight:600;letter-spacing:.2em;text-indent:.2em;}
/* 悬浮的返回战斗：比入口小标签大一号，改实底 */
#igs-overlay ${R} .igs-combat-entry-return{min-height:40px;padding:10px 26px;font-size:15px;justify-content:center;align-items:center;}
#igs-overlay ${R}[data-combat-skin="initial"] .igs-combat-entry-btn{background:var(--ce-bg);text-shadow:none;border-radius:var(--ce-r);}
/* 亲密对决「发起」：宽屏落在画面左侧对话框上沿之上，窄屏阅读贴在底部输入框上方靠左，log 列表底边让出位置；点击区不小于 44px */
${L}{position:absolute;left:16px;bottom:calc(24px + var(--igs-dialog-h,160px) + var(--igs-toolbar-h,50px) + 12px);z-index:7;max-width:calc(100% - 32px);pointer-events:auto;}
#igs-overlay.igs-toolbar-top ${L}{bottom:calc(24px + var(--igs-dialog-h,160px) + 12px);}
#igs-overlay.igs-floating ${L}{bottom:calc(14px + var(--igs-dialog-h,160px) + var(--igs-toolbar-h,50px) + 10px);}
#igs-overlay.igs-floating.igs-toolbar-top ${L}{bottom:calc(14px + var(--igs-dialog-h,160px) + 10px);}
#igs-overlay[data-igs-comic] ${L}{bottom:calc(18px + var(--igs-comic-controls-h,56px) + 12px)!important;}
#igs-overlay[data-igs-log-reader="on"] ${L}{left:var(--igs-log-edge)!important;bottom:calc(var(--igs-log-foot) + 10px)!important;}
#igs-overlay[data-igs-log-reader="on"]:has(${L}) #igs-log .igs-log-scroll{bottom:calc(var(--igs-log-foot) + 60px);}
#igs-overlay:is(.igs-record-screen-open,.igs-turn-index-open,[data-igs-combat-open],[data-igs-cg-only="1"],:has(.igs-live-phone)) ${L}{display:none;}
#igs-overlay ${L} .igs-combat-entry-return{min-height:44px;min-width:44px;padding:10px 26px;font-size:15px;justify-content:center;align-items:center;border:0;background:var(--ce-bg,#1c1c1e);color:var(--ce-ink,#f4f1f6);}
${L} .igs-combat-entry-btn:active{transform:translateY(2px);}
/* 准备中：三点跳动 + 文字 + 取消；阻断提示沿用同一组变量 */
${P} .igs-combat-loading{display:flex;flex-direction:column;align-items:center;gap:14px;margin:28px 0 0;}
${P} .igs-combat-loading-dots{display:flex;gap:8px;}
${P} .igs-combat-loading-dots i{width:9px;height:9px;border-radius:var(--ce-br,50%);background:var(--ce-acc,var(--igs-cb-warm));animation:igs-combat-loading-dot 1s ease-in-out infinite;}
${P} .igs-combat-loading-dots i:nth-child(2){animation-delay:.16s;}
${P} .igs-combat-loading-dots i:nth-child(3){animation-delay:.32s;}
${P} .igs-combat-loading .igs-combat-state{margin:0;}
${P} .igs-combat-blocked{display:flex;flex-direction:column;align-items:center;gap:12px;}
${P} .igs-combat-blocked .igs-combat-state{margin:24px 0 0;}
@keyframes igs-combat-loading-dot{0%,80%,100%{opacity:.3;transform:translateY(0);}40%{opacity:1;transform:translateY(-6px);}}
${P}[data-igs-combat-reduced] .igs-combat-loading-dots i,#igs-overlay[data-igs-quality="low"] ${P} .igs-combat-loading-dots i{animation:none;opacity:.7;}
@media(prefers-reduced-motion:reduce){${P} .igs-combat-loading-dots i{animation:none;opacity:.7;}}
/* 面板打开时，阅读器战斗名牌（VS 战斗中）不再压在面板顶栏的关卡名上 */
#igs-overlay[data-igs-combat-open] .igs-fx-battle-plate{display:none;}
`;
