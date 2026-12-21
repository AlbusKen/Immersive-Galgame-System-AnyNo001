// 本卡的新存档欢迎舞台：挂到宿主文档，不依赖 #0 消息 iframe 的尺寸。
import { SURVIVAL_BG_ASSETS } from '../../survival/survival-bg-catalog.js';
import { shelterCrestImg } from './camp-panel-icons.js';
import { IGS_UI_FONT_SANS } from '../../styles/ui-material.js';

export const WELCOME_ROOT_ID = 'igs-survival-welcome';
export const WELCOME_STYLE_ID = 'igs-survival-welcome-style';

const WELCOME_CSS = `
#${WELCOME_ROOT_ID} {
  position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh;
  z-index: 2147483069; display: none; overflow: auto; overscroll-behavior: contain;
  background: #0a0c10; color: #eeeae0; isolation: isolate;
  font-family: ${IGS_UI_FONT_SANS};
  text-shadow: none; box-sizing: border-box;
}
#${WELCOME_ROOT_ID}[data-open="1"] { display: flex; }
#${WELCOME_ROOT_ID} * { box-sizing: border-box; }
#${WELCOME_ROOT_ID} .igs-welcome-bg,
#${WELCOME_ROOT_ID} .igs-welcome-vignette { position: absolute; inset: 0; pointer-events: none; }
#${WELCOME_ROOT_ID} .igs-welcome-bg { background-size: cover; background-position: center; z-index: -2; }
#${WELCOME_ROOT_ID} .igs-welcome-vignette {
  z-index: -1;
  background: linear-gradient(180deg, rgba(6,9,14,.6), rgba(6,9,14,.12) 35%, rgba(6,9,14,.92)),
    radial-gradient(ellipse at center, transparent 12%, rgba(4,6,9,.8));
}
#${WELCOME_ROOT_ID} .igs-welcome-shell {
  width: min(1100px, 100%); min-height: 100%; margin: auto; padding: clamp(24px, 6vw, 80px);
  display: flex; flex-direction: column; justify-content: space-between; gap: 64px;
}
#${WELCOME_ROOT_ID} .igs-welcome-brand { display: flex; align-items: center; gap: 20px; }
#${WELCOME_ROOT_ID} .igs-welcome-crest { flex-shrink: 0; filter: drop-shadow(0 4px 18px #000); }
#${WELCOME_ROOT_ID} h1 { margin: 0 0 12px; color: #f2ece0; font-size: clamp(32px, 5vw, 62px); letter-spacing: .12em; line-height: 1.2; }
#${WELCOME_ROOT_ID} .igs-welcome-subtitle { margin: 0; color: #c5c3bc; font-size: clamp(13px, 1.7vw, 17px); line-height: 1.8; }
#${WELCOME_ROOT_ID} .igs-welcome-setup { max-width: 640px; }
#${WELCOME_ROOT_ID} h2 { margin: 0 0 14px; font-size: 21px; letter-spacing: .08em; color: #e1b580; }
#${WELCOME_ROOT_ID} .igs-welcome-desc { margin: 0 0 28px; font-size: 16px; line-height: 1.9; color: #dbd7ce; }
#${WELCOME_ROOT_ID} .igs-welcome-difficulties { display: flex; gap: 10px; margin-bottom: 10px; }
#${WELCOME_ROOT_ID} .igs-welcome-diff-hint { margin: 0 0 18px; font-size: 13px; line-height: 1.65; color: #b7b0a5; }
#${WELCOME_ROOT_ID} .igs-welcome-topbar { display: flex; justify-content: flex-end; }
#${WELCOME_ROOT_ID} [data-welcome-close] { padding: 7px 14px; font-size: 13px; color: #c5c3bc; background: rgba(13,16,20,.72); }
#${WELCOME_ROOT_ID} button {
  appearance: none; font: inherit; cursor: pointer; border-radius: 3px;
  border: 1px solid #68625a; color: #e8e1d4; background: rgba(13,16,20,.8);
}
#${WELCOME_ROOT_ID} [data-difficulty] { flex: 1; padding: 14px 8px; display: flex; justify-content: center; gap: 12px; }
#${WELCOME_ROOT_ID} [data-difficulty] span { color: #b7b0a5; }
#${WELCOME_ROOT_ID} [aria-pressed="true"] { border-color: #d6a36b; background: rgba(112,73,40,.65); }
#${WELCOME_ROOT_ID} button:hover { border-color: #e5c08f; }
#${WELCOME_ROOT_ID} button:focus-visible { outline: 2px solid #f1ce9e; outline-offset: 4px; }
#${WELCOME_ROOT_ID} [data-welcome-start] { width: 100%; padding: 17px; font-size: 19px; font-weight: 700; letter-spacing: .15em; background: #9e542e; border-color: #d89459; }
@media (max-width: 560px) {
  #${WELCOME_ROOT_ID} .igs-welcome-brand { align-items: flex-start; gap: 12px; }
  #${WELCOME_ROOT_ID} .igs-welcome-crest { width: 52px !important; height: 52px !important; }
  #${WELCOME_ROOT_ID} [data-difficulty] { flex-direction: column; align-items: center; gap: 5px; font-size: 14px; }
  #${WELCOME_ROOT_ID} .igs-welcome-desc { font-size: 14px; }
}
`;

const DIFFICULTY_HINTS = Object.freeze({
    relaxed: '休整模式：产出 1.2× · 消耗 0.85× · 威胁 0.8× · 初始士气 70（偏重叙事与建设体验）',
    standard: '标准求生：产出 1.0× · 消耗 1.0× · 威胁 1.0× · 初始士气 62（严苛但可控的废土节奏）',
    hard: '焦土硬核：产出 0.9× · 消耗 1.15× · 威胁 1.2× · 初始士气 56（高危高耗，每步精打细算）',
});

export function createSurvivalWelcomePanel({ global, protagonistCreator, survivalBgCache }) {
    const doc = global.document;
    let root = null;
    let destroyed = false;
    let autoOpened = false;
    let difficulty = 'standard';

    function close() {
        if (root) {
            root.dataset.open = '0';
            root.inert = true;
            root.setAttribute('inert', '');
            root.setAttribute('aria-hidden', 'true');
        }
        return { ok: true };
    }

    function handleClick(event) {
        if (event.target.closest('[data-welcome-close]')) {
            close();
            return;
        }
        const choice = event.target.closest('[data-difficulty]');
        if (choice) {
            difficulty = choice.dataset.difficulty;
            root.querySelectorAll('[data-difficulty]').forEach((button) => {
                button.setAttribute('aria-pressed', String(button === choice));
            });
            const hintEl = root.querySelector('[data-welcome-diff-hint]');
            if (hintEl) hintEl.textContent = DIFFICULTY_HINTS[difficulty] || DIFFICULTY_HINTS.standard;
        } else if (event.target.closest('[data-welcome-start]')) {
            close();
            void protagonistCreator.open({ scenario: 'open_wasteland', difficulty });
        }
    }

    function handleKeydown(event) {
        if (event.key === 'Escape' && root?.dataset.open === '1') {
            close();
        }
    }

    function open() {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (!doc?.body) return { ok: false, reason: 'dom-unavailable' };
        if (!root) {
            const style = doc.createElement('style');
            style.id = WELCOME_STYLE_ID;
            style.textContent = WELCOME_CSS;
            doc.head.appendChild(style);
            root = doc.createElement('div');
            root.id = WELCOME_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-modal', 'true');
            root.setAttribute('aria-labelledby', 'igs-welcome-title');
            root.innerHTML = `
                <div class="igs-welcome-bg" aria-hidden="true"></div>
                <div class="igs-welcome-vignette" aria-hidden="true"></div>
                <div class="igs-welcome-shell">
                    <div class="igs-welcome-topbar">
                        <button type="button" data-welcome-close>返回酒馆</button>
                    </div>
                    <header class="igs-welcome-brand">
                        ${shelterCrestImg(88, 'igs-welcome-crest')}
                        <div><h1 id="igs-welcome-title">灰烬避难所</h1>
                        <p class="igs-welcome-subtitle">灰烬落满铁皮棚顶，旧国道在暮色里只剩一条断线。</p></div>
                    </header>
                    <section class="igs-welcome-setup" aria-label="求生开局">
                        <h2>开放式废土序章</h2>
                        <p class="igs-welcome-desc">背上最后几份干粮踏入灰烬荒原——在风沙吞没前寻找同行者，选定一处立足之地，点起属于你的第一簇火塘。</p>
                        <div class="igs-welcome-difficulties" role="group" aria-label="求生难度">
                            <button type="button" data-difficulty="relaxed" aria-pressed="false">休整<span>1.2×</span></button>
                            <button type="button" data-difficulty="standard" aria-pressed="true">标准<span>1.0×</span></button>
                            <button type="button" data-difficulty="hard" aria-pressed="false">焦土硬核<span>0.9×</span></button>
                        </div>
                        <p class="igs-welcome-diff-hint" data-welcome-diff-hint>${DIFFICULTY_HINTS[difficulty] || DIFFICULTY_HINTS.standard}</p>
                        <button type="button" data-welcome-start>开始求生</button>
                    </section>
                </div>`;
            root.addEventListener('click', handleClick);
            doc.addEventListener('keydown', handleKeydown);
            (doc.documentElement || doc.body).appendChild(root);
            void survivalBgCache.applyBackground(root.querySelector('.igs-welcome-bg'), SURVIVAL_BG_ASSETS.cold_night_shelter);
        }
        root.dataset.open = '1';
        root.inert = false;
        root.removeAttribute('inert');
        root.removeAttribute('aria-hidden');
        root.querySelector(`[data-difficulty="${difficulty}"]`).focus();
        return { ok: true };
    }

    function autoOpen(view, pending = false) {
        if (autoOpened || pending || !view?.ok || view.preview.started || view.preview.protagonist) return;
        autoOpened = true;
        open();
    }

    function unmount() {
        doc?.removeEventListener('keydown', handleKeydown);
        if (root) {
            root.removeEventListener('click', handleClick);
            root.remove();
            root = null;
        }
        doc?.getElementById(WELCOME_STYLE_ID)?.remove();
        autoOpened = false;
        difficulty = 'standard';
    }

    function destroy() {
        destroyed = true;
        unmount();
    }

    return { open, close, autoOpen, unmount, destroy };
}
