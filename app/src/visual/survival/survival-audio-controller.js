import { SURVIVAL_BGM_SCENES, resolveSurvivalBgmTrack } from '../../survival/survival-bgm-catalog.js';
import { buildJsDelivrMirrorUrls, getPreferredMirrorHost } from '../../survival/cdn-mirrors.js';
import { listActiveSpecialEvents } from '../../survival/camp-events.js';
import { listPendingRaids } from '../../survival/edict-raid-engine.js';
import { busInput, getAudioBus, primeAudioSession, resumeAudioBus, watchPageAway } from '../igs-ui/audio-bus.js';
import { applySceneAudio, cancelSceneAudio } from '../igs-ui/scene-audio.js';
import { BATTLE_SFX_PARTIALS, playBattleSfx } from '../igs-ui/fx-battle-sfx.js';

const KEY = 'igs.survival.audio.v1';
const DEFAULTS = Object.freeze({
    bgmEnabled: true, bgmVolume: 0.16, ambientEnabled: true, ambientVolume: 0.12, sfxEnabled: true, sfxVolume: 0.35,
});
const CHANNELS = { bgm: '配乐', ambient: '环境', sfx: '音效' };
const ID = 'igs-survival-audio-ctrl';
const PANELS = {
    combat: 'igs-survival-combat-host', creator: 'igs-survival-protagonist-creator', editor: 'igs-survival-sprite-editor',
    welcome: 'igs-survival-welcome', spire: 'igs-survival-spire-panel', expedition: 'igs-survival-expedition-panel', camp: 'igs-survival-camp-panel',
};
const AMBIENCE = {
    welcome: { weather: '小雪', location: '火塘' }, creator: { location: '烛光' },
    camp_day: { weather: '微风' }, camp_night: { weather: '小雪', location: '火塘' },
    crisis: { weather: '大风' }, expedition: { weather: '微风' }, spire: { weather: '大风', location: '遗迹' },
    gameover: { weather: '小雪' },
};

function normalize(settings) {
    const result = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
        const value = settings?.[key];
        if (typeof value !== typeof DEFAULTS[key]) continue;
        if (typeof value === 'boolean') result[key] = value;
        else if (Number.isFinite(value)) result[key] = Math.min(1, Math.max(0, value));
    }
    return result;
}

export function resolveSurvivalAudioScene(open, preview = {}) {
    if (open.combat) return 'combat';
    if (open.gameover || ((open.spire || open.camp) && preview.gameOver?.gameOver)) return 'gameover';
    if (open.creator || open.editor) return 'creator';
    if (open.welcome) return 'welcome';
    if (open.spire) return 'spire';
    if (open.expedition) return 'expedition';
    if (!open.camp) return open.story ? 'story' : '';
    if (listActiveSpecialEvents(preview).some(ev => ev.kind === 'urgent' || ev.kind === 'crisis')
        || listPendingRaids(preview).some(raid => ['pending', 'active', 'in-combat'].includes(raid.status))
        || preview.camp?.incidents?.some(i => i?.status === 'active') || preview.threat?.active?.status === 'arrived') return 'crisis';
    const clock = preview.clock || {};
    return (clock.slot ?? clock.slotIndex) >= 2 || /黄昏|夜/.test(clock.slotName) ? 'camp_night' : 'camp_day';
}

const CSS = `
#${ID}{position:fixed;top:calc(8px + env(safe-area-inset-top));right:calc(108px + env(safe-area-inset-right));z-index:2147483130;color:#eceae4;font:12px/1.5 system-ui,sans-serif;pointer-events:auto}
#${ID}[data-scene="welcome"]{top:calc(5.68vh - 7px);right:4.03vw}
#${ID}[hidden],#${ID} [hidden]{display:none!important}
#${ID} button{border:none;background:transparent;box-shadow:none;color:rgba(236,234,228,.66);font:inherit;cursor:pointer;padding:0}
#${ID} button:hover{color:#fff}
#${ID} :is(button,input,a):focus{outline:none}
#${ID} :is(button,input,a):focus-visible{filter:drop-shadow(0 0 4px rgba(236,234,228,.48))}
#${ID} .pulse{display:flex;align-items:center;justify-content:center;gap:3px;width:30px;height:30px;background:transparent;border:none;box-shadow:none}
#igs-ctrl-bar > #${ID}{position:relative;inset:auto;flex:none}
#igs-ctrl-bar > #${ID} .pulse{width:40px;height:40px}
#igs-ctrl-bar > #${ID} section{top:44px;max-height:calc(100dvh - 76px)}
#igs-ctrl-bar > #${ID} header button{min-height:40px}
#${ID} i{width:2px;border-radius:2px;height:12px;background:rgba(236,234,228,.72);animation:igs-survival-level .9s ease-in-out infinite alternate}
#${ID} .pulse:hover i{background:#fff}
#${ID} i:first-child{height:8px;animation-delay:-.6s}#${ID} i:last-child{height:10px;animation-delay:-.3s}
@keyframes igs-survival-level{from{transform:scaleY(.35)}to{transform:scaleY(1.1)}}
@media(prefers-reduced-motion:reduce){#${ID} i{animation:none}}
#${ID}[data-muted="true"] i{display:none}#${ID}[data-muted="true"] .pulse:after{content:'';width:1px;height:16px;background:rgba(236,234,228,.42);transform:rotate(42deg)}
#${ID} section{position:absolute;right:0;top:37px;width:min(248px,calc(100vw - 84px));padding:12px 14px;max-height:calc(100dvh - 72px);overflow:auto;box-sizing:border-box;
  background:rgba(12,13,16,.62);backdrop-filter:blur(18px);border:none;border-radius:3px;box-shadow:0 12px 32px rgba(0,0,0,.42)}
#${ID} header,#${ID} section>div,#${ID} label{display:flex;align-items:center;gap:9px;margin:0;background:none}
#${ID} header span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#${ID} a{font-size:10px;color:rgba(236,234,228,.64);text-decoration:none}
#${ID} label{height:31px;white-space:nowrap;cursor:pointer}
#${ID} input{-webkit-appearance:none;appearance:none;margin:0;padding:0;cursor:pointer;border:none;box-shadow:none}
#${ID} input[type=range]{flex:1;min-width:0;height:16px;background:linear-gradient(to right,rgba(236,234,228,.82) var(--volume),rgba(255,255,255,.16) var(--volume)) center/100% 2px no-repeat}
#${ID} input::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:8px;height:8px;border:none;border-radius:50%;box-shadow:none;background:#eceae4}
#${ID} input::-moz-range-thumb{width:8px;height:8px;border:none;border-radius:50%;box-shadow:none;background:#eceae4}
/* 酒馆会给选中的 checkbox 注入对勾；保留原生交互，外观只绘在相邻滑道上。 */
#${ID} input[type=checkbox]{position:absolute!important;opacity:0!important;width:0!important;height:0!important;margin:0!important;padding:0!important;pointer-events:none!important}
#${ID} input[type=checkbox]::before,#${ID} input[type=checkbox]::after{content:none!important;display:none!important}
#${ID} .sw{position:relative;flex:none;width:26px;height:14px;border-radius:7px;background:rgba(255,255,255,.12)}
#${ID} .sw::before{content:'';position:absolute;left:2px;top:2px;width:10px;height:10px;border-radius:50%;background:rgba(236,234,228,.46)}
#${ID} input[type=checkbox]:checked+.sw{background:rgba(236,234,228,.34)}
#${ID} input[type=checkbox]:checked+.sw::before{transform:translateX(12px);background:#eceae4}
#${ID} input[type=checkbox]:focus-visible+.sw{box-shadow:0 0 6px rgba(236,234,228,.48)}
`;

function mountControl(doc, change, skip) {
    const root = doc.createElement('div');
    root.id = ID;
    root.hidden = true;
    const style = doc.createElement('style');
    style.id = `${ID}-style`;
    style.textContent = CSS;
    doc.head.appendChild(style);
    root.innerHTML = `<button type="button" class="pulse" aria-label="声音" aria-expanded="false"><i></i><i></i><i></i></button>
        <section hidden><header><span></span><button type="button">换一首</button></header><a target="_blank" rel="noopener noreferrer"></a>
        ${Object.entries(CHANNELS).map(([key, label]) => `<div><label><input type="checkbox" role="switch" name="${key}Enabled"><span class="sw" aria-hidden="true"></span>${label}</label>
            <input type="range" min="0" max="100" name="${key}Volume" aria-label="${label}音量"></div>`).join('')}</section>`;
    const button = root.querySelector('.pulse');
    const pop = root.querySelector('section');
    const inputs = [...root.querySelectorAll('input')];
    const credit = root.querySelector('a');
    const title = root.querySelector('span');
    const expand = on => { pop.hidden = !on; button.setAttribute('aria-expanded', String(on)); };
    button.onclick = () => expand(pop.hidden);
    pop.querySelector('button').onclick = skip;
    root.oninput = ({ target }) => change({ [target.name]: target.type === 'range' ? target.valueAsNumber / 100 : target.checked });
    const outside = event => { if (!pop.hidden && !root.contains(event.target)) expand(false); };
    const escape = event => {
        if (event.key !== 'Escape' || pop.hidden) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        expand(false);
        button.focus();
    };
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('click', outside, true);
    doc.defaultView.addEventListener('keydown', escape, true);
    doc.documentElement.appendChild(root);
    return {
        root,
        render(track, settings, scene, hidden) {
            root.dataset.scene = scene || '';
            root.hidden = hidden;
            if (hidden) expand(false);
            root.dataset.muted = String(!Object.keys(CHANNELS).some(k => settings[`${k}Enabled`] && settings[`${k}Volume`]));
            if (track) {
                title.textContent = title.title = track.name;
                credit.href = track.source;
                credit.textContent = `音乐：${track.credit}`;
            }
            for (const input of inputs) {
                if (input.type === 'range') {
                    input.value = Math.round(settings[input.name] * 100);
                    input.style.setProperty('--volume', `${input.value}%`);
                } else input.checked = settings[input.name];
            }
        },
        destroy() {
            button.onclick = pop.querySelector('button').onclick = root.oninput = null;
            doc.removeEventListener('pointerdown', outside, true);
            doc.removeEventListener('click', outside, true);
            doc.defaultView.removeEventListener('keydown', escape, true);
            root.remove();
            style.remove();
        },
    };
}

// 独立的媒体增益包络：换曲与闪避互不覆盖，旧音源淡出结束即断开。
function createMusic(global) {
    let current = null;
    const entries = new Set();
    function release(entry) {
        entries.delete(entry);
        clearTimeout(entry.timer);
        entry.audio.onerror = null;
        entry.audio.pause();
        entry.audio.removeAttribute('src');
        entry.audio.load();
        entry.source?.disconnect();
        entry.level?.disconnect();
        entry.duck?.disconnect();
    }
    function fade(entry, value, ms, done) {
        clearTimeout(entry.timer);
        if (entry.level) {
            const now = entry.level.context.currentTime;
            const param = entry.level.gain;
            const start = param.value;
            param.cancelScheduledValues(now);
            param.setValueAtTime(start, now);
            param.linearRampToValueAtTime(value, now + ms / 1000);
            if (done) entry.timer = setTimeout(done, ms);
        } else {
            const start = entry.audio.volume;
            const since = Date.now();
            const tick = () => {
                const t = Math.min(1, (Date.now() - since) / ms);
                entry.audio.volume = start + (value - start) * t;
                if (t < 1) entry.timer = setTimeout(tick, 40);
                else done?.();
            };
            tick();
        }
    }
    async function play(entry, ms) {
        const attempt = ++entry.attempt;
        entry.blocked = false;
        try {
            await entry.audio.play();
            if (entry !== current || entry.attempt !== attempt || entry.paused) return;
            entry.playing = true;
            fade(entry, entry.volume, ms);
        } catch (error) {
            if (entry !== current || entry.attempt !== attempt || entry.paused) return;
            if (error?.name === 'NotAllowedError') entry.blocked = true;
            else if (error?.name !== 'AbortError') nextMirror(entry, ms);
        }
    }
    function nextMirror(entry, ms) {
        if (entry !== current || entry.paused) return;
        const url = entry.urls.shift();
        if (!url) { current = null; release(entry); return; }
        entry.audio.src = url;
        entry.audio.onerror = () => nextMirror(entry, ms);
        void play(entry, ms);
    }
    function sync(track, volume, ms, away) {
        if (!track || !volume) {
            for (const entry of entries) if (entry !== current) release(entry);
        }
        if (away) {
            for (const entry of entries) {
                if (entry !== current) { release(entry); continue; }
                entry.paused = true;
                entry.playing = false;
                fade(entry, 0, 160, () => entry.audio.pause());
            }
            return;
        }
        if (track && volume > 0) resumeAudioBus({ retry: false });
        if (current && current.track === track && volume > 0) {
            const changed = current.volume !== volume;
            current.volume = volume;
            if (current.paused) {
                clearTimeout(current.timer);
                current.paused = false;
                void play(current, 300);
            } else if (changed && current.playing) fade(current, volume, 90);
            return;
        }
        const old = current;
        current = null;
        if (old) {
            if (old.playing) fade(old, 0, ms, () => release(old));
            else release(old);
        }
        if (!track || !volume || !global.Audio) return;
        const audio = new global.Audio();
        audio.loop = true;
        const urls = buildJsDelivrMirrorUrls(track.url, { preferredHost: getPreferredMirrorHost(global) });
        const entry = { track, volume, audio, urls, attempt: 0 };
        const ctx = getAudioBus()?.ctx;
        if (ctx?.createMediaElementSource) {
            audio.crossOrigin = 'anonymous';
            entry.source = ctx.createMediaElementSource(audio);
            entry.level = ctx.createGain();
            entry.level.gain.value = 0;
            entry.duck = ctx.createGain();
            entry.source.connect(entry.level);
            entry.level.connect(entry.duck);
            entry.duck.connect(busInput('bgm'));
        } else audio.volume = 0;
        entries.add(entry);
        current = entry;
        nextMirror(entry, ms);
    }
    return {
        sync,
        unlock() {
            if (current?.blocked && !current.paused) void play(current, 500);
        },
        duck() {
            // duckSceneAudio 管理 scene-audio 的图层；这里仅压低生存版自有媒体分支。
            const node = current?.duck;
            if (!node) return;
            const now = node.context.currentTime;
            node.gain.cancelScheduledValues(now);
            node.gain.setTargetAtTime(0.7, now, 0.025);
            node.gain.setTargetAtTime(1, now + 0.26, 0.14);
        },
        destroy() {
            current = null;
            for (const entry of entries) release(entry);
        },
    };
}

export function createSurvivalAudioController({ global = globalThis, getCampState, getPreview, getStory } = {}) {
    const doc = global.document;
    let settings = DEFAULTS;
    try { settings = normalize(JSON.parse(global.localStorage?.getItem(KEY) || '{}')); } catch { /* 私密模式 */ }
    let scene = '';
    let track = null;
    let preferred = null;
    let destroyed = false;
    let primed = false;
    const music = createMusic(global);
    const effects = new Map();
    const ui = doc?.head && doc.defaultView && doc.createElement ? mountControl(doc, setSettings, () => refresh(true)) : null;
    const page = watchPageAway(doc, () => refresh());
    const observer = ui && global.MutationObserver ? new global.MutationObserver(() => refresh()) : null;
    const mobile = ui && global.matchMedia?.('(max-width: 720px), (orientation: landscape) and (max-height: 430px)');
    const onLayoutChange = () => refresh();
    mobile?.addEventListener?.('change', onLayoutChange);
    const gestures = ['pointerdown', 'click', 'keydown', 'touchend'];
    function unlock() {
        if (destroyed || !scene || page?.away()) return;
        if (!primed) { primeAudioSession(global); primed = true; }
        if (getAudioBus()?.ctx.state !== 'running') resumeAudioBus({ retry: false });
        music.unlock();
    }
    for (const type of gestures) doc?.addEventListener?.(type, unlock, true);

    function stopEffects() {
        for (const [sound, timer] of effects) { clearTimeout(timer); sound.stop(); }
        effects.clear();
    }
    function playSfx(kind) {
        if (destroyed || page?.away() || !settings.sfxEnabled || !settings.sfxVolume) return;
        const sound = playBattleSfx(kind, { enabled: settings.sfxEnabled, volume: settings.sfxVolume });
        if (!sound) return;
        if (/^battle-(gun|blast|explosion)/.test(kind)) music.duck();
        const end = Math.max(...BATTLE_SFX_PARTIALS[kind].map(p => p.start + p.duration));
        effects.set(sound, setTimeout(() => effects.delete(sound), end * 1000 + 200));
    }
    function refresh(skip = false) {
        if (destroyed || !ui) return;
        // 舞台根节点均直接挂在 html 下；只观察开关属性和营地整页刷新，不监听战斗/打字动画子树。
        observer?.disconnect();
        observer?.observe(doc.documentElement, { childList: true });
        const open = {};
        for (const [key, id] of Object.entries(PANELS)) {
            const el = doc.getElementById(id);
            if (!el) continue;
            observer?.observe(el, { attributeFilter: ['data-open', 'data-acu-configuring'], childList: key === 'camp' || key === 'spire' });
            open[key] = el.dataset.open === '1';
        }
        const camp = open.camp ? getCampState?.() : null;
        if (camp?.activeTab === 'expedition') open.expedition = true;
        const overlay = doc.getElementById('igs-overlay');
        open.story = !!overlay && !overlay.hidden && overlay.style.display !== 'none';
        if (overlay?.parentElement?.classList.contains('igs-embedded-root')) {
            observer?.observe(overlay.parentElement.parentElement, { childList: true });
        }
        const preview = (!open.spire && camp?.lastView?.preview) || getPreview?.() || {};
        const next = resolveSurvivalAudioScene(open, preview);
        // 复用同一浮控，离开阅读器时归还给全局宿主，避免随阅读器卸载而丢失。
        const toolbar = next === 'story' && mobile?.matches && overlay.matches('.igs-mode-fullscreen, .igs-mode-web')
            ? overlay.querySelector('#igs-ctrl-bar') : null;
        const parent = toolbar || doc.documentElement;
        if (ui.root.parentNode !== parent) parent.appendChild(ui.root);
        if (mobile?.matches && overlay) observer?.observe(overlay, { attributeFilter: ['class', 'hidden'] });

        const context = next === 'story' ? (getStory?.() || {}) : AMBIENCE[next];
        const pick = resolveSurvivalBgmTrack(next, context);
        if (skip) track = resolveSurvivalBgmTrack(next, { skip: true, currentId: track?.id });
        else if (next !== scene || pick !== preferred) track = pick;
        preferred = pick;
        const ms = next !== scene && next === 'combat' ? 320 : next !== scene && scene === 'combat' ? 1800 : 1400;
        scene = next;
        const away = page?.away();
        const configuring = open.welcome && doc.getElementById(PANELS.welcome)?.dataset.acuConfiguring === '1';
        ui.render(track, settings, scene, !scene || configuring || !!doc.getElementById('igs-unified-settings'));
        const volume = settings.bgmEnabled ? settings.bgmVolume : 0;
        music.sync(track, volume, !scene || !volume ? 250 : ms, away);
        if (!scene || away || !settings.sfxEnabled || !settings.sfxVolume) stopEffects();
        applySceneAudio(ui.root, {
            active: !!context && !away,
            context,
            ambient: { enabled: settings.ambientEnabled && settings.ambientVolume > 0, volume: settings.ambientVolume },
        });
    }
    function setSettings(patch) {
        if (destroyed) return;
        settings = normalize({ ...settings, ...patch });
        try { global.localStorage?.setItem(KEY, JSON.stringify(settings)); } catch { /* 本次会话内仍生效 */ }
        refresh();
    }
    function destroy() {
        if (destroyed) return;
        destroyed = true;
        observer?.disconnect();
        mobile?.removeEventListener?.('change', onLayoutChange);
        page?.stop();
        for (const type of gestures) doc?.removeEventListener?.(type, unlock, true);
        stopEffects();
        music.destroy();
        if (ui) cancelSceneAudio(ui.root);
        ui?.destroy();
    }
    refresh();
    return {
        refresh, destroy, setSettings, playSfx, skip: () => refresh(true),
        getState: () => ({ scene, sceneName: SURVIVAL_BGM_SCENES[scene]?.name, track, settings: { ...settings }, hidden: !ui || ui.root.hidden }),
    };
}
