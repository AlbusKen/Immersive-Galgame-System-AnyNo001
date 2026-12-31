import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { SURVIVAL_BGM_FILES, SURVIVAL_BGM_SCENES, resolveSurvivalBgmTrack } from '../src/survival/survival-bgm-catalog.js';
import { verifySurvivalBundleAssets } from '../scripts/build-survival.js';
import { createSurvivalAudioController } from '../src/visual/survival/survival-audio-controller.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { getAudioBus, resetAudioBusForTest } from '../src/visual/igs-ui/audio-bus.js';
import { playBattleSfx } from '../src/visual/igs-ui/fx-battle-sfx.js';
import { cardStrike } from '../src/visual/igs-ui/combat-strike.js';
import { combatWeaponSfx } from '../src/visual/igs-ui/combat-panel.js';

const key = 'igs.survival.audio.v1';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('废土配乐包含 14 首署名音源，十个场景按主备顺序循环换曲', () => {
    const expected = {
        welcome: ['peaceful-desolation', 'dark-times'],
        creator: ['the-reveal', 'trio-for-piano-cello-and-clarinet'],
        camp_day: ['windswept', 'trio-for-piano-cello-and-clarinet'],
        camp_night: ['heartbreaking', 'measured-paces'],
        crisis: ['industrial-cinematic', 'oppressive-gloom'],
        expedition: ['ghostpocalypse-2-the-call', 'dark-fog'],
        spire: ['shadowlands-5-antechamber', 'ghostpocalypse-2-the-call'],
        combat: ['darkling', 'volatile-reaction'],
        gameover: ['dark-times', 'heartbreaking'],
        story: ['windswept', 'peaceful-desolation', 'measured-paces', 'trio-for-piano-cello-and-clarinet'],
    };
    const credits = readFileSync(new URL('../assets/bgm/CREDITS.md', import.meta.url), 'utf8');
    const pages = new Set();
    const files = new Set(SURVIVAL_BGM_FILES);
    assert.equal(files.size, 14);
    assert.equal(files.size, SURVIVAL_BGM_FILES.length);
    assert.equal(Object.keys(SURVIVAL_BGM_SCENES).length, 10);
    const used = new Set();
    for (const [scene, { tracks }] of Object.entries(SURVIVAL_BGM_SCENES)) {
        assert.deepEqual(tracks.map(t => t.id), expected[scene]);
        assert.equal(resolveSurvivalBgmTrack(scene), tracks[0]);
        for (const [i, track] of tracks.entries()) {
            assert.equal(resolveSurvivalBgmTrack(scene, { skip: true, currentId: track.id }), tracks[(i + 1) % tracks.length]);
            assert.equal(track.credit, 'Kevin MacLeod (CC-BY 4.0)');
            assert.match(track.source, /^https:\/\/incompetech\.com\/music\/royalty-free\/index\.html\?isrc=USUAN\d{7}$/);
            assert.ok(credits.includes(track.source));
            pages.add(track.source);
            assert.equal(track.file, `incompetech-${track.id}.mp3`);
            assert.equal(track.url, new URL(`../assets/bgm/${track.file}`, import.meta.url).href);
            assert.ok(statSync(new URL(track.url)).size > 100 * 1024);
            used.add(track.file);
        }
    }
    assert.equal(pages.size, 14);
    assert.deepEqual(files, used);
    assert.throws(() => verifySurvivalBundleAssets('./survival-bgm/missing.mp3'), /missing\.mp3/);
});

test('旅途按天气、地点和情绪选曲，常态为荒原风息', () => {
    const story = context => resolveSurvivalBgmTrack('story', context).id;
    for (const weather of ['大雨', '小雪', '雷暴', 'snow']) assert.equal(story({ weather }), 'peaceful-desolation');
    for (const mood of ['悲伤', '哀悼', 'sad']) assert.equal(story({ mood }), 'trio-for-piano-cello-and-clarinet');
    for (const location of ['地下掩体', '废墟']) assert.equal(story({ location }), 'measured-paces');
    assert.equal(story({ mood: '悬疑' }), 'measured-paces');
    assert.equal(story({ weather: '晴', mood: '平静', time: '夜' }), 'windswept');
});

function setup(t, options = {}) {
    const { window } = new JSDOM('<!doctype html>', { url: 'https://localhost/', pretendToBeVisual: true });
    const doc = window.document;
    window.matchMedia = options.matchMedia || (() => ({ matches: false }));
    doc.hasFocus = () => true;
    const audio = [];
    window.Audio = class {
        constructor(src) { this.src = src; this.paused = true; if (!src) audio.push(this); }
        async play() {
            if (options.blocked) throw new window.DOMException('', 'NotAllowedError');
            this.paused = false;
        }
        pause() { this.paused = true; }
        load() {}
        removeAttribute() { this.src = ''; }
    };
    const panel = id => {
        const el = doc.createElement('div');
        el.id = id;
        el.dataset.open = '1';
        doc.documentElement.appendChild(el);
        return el;
    };
    const preview = { clock: { slot: 1 } };
    const ctrl = createSurvivalAudioController({ global: window, getPreview: () => preview, getStory: () => ({ weather: '暴雨' }) });
    const root = doc.getElementById('igs-survival-audio-ctrl');
    t.after(() => { ctrl.destroy(); window.close(); resetAudioBusForTest(); });
    return { window, doc, root, ctrl, audio, panel, preview };
}

test('手机阅读器复用声音控件，旋转至桌面或移除阅读器后归还全局宿主', async t => {
    const media = { matches: true };
    const { doc, panel, root, ctrl } = setup(t, { matchMedia: () => media });
    const overlay = panel('igs-overlay');
    overlay.className = 'igs-mode-fullscreen igs-toolbar-top';
    overlay.innerHTML = '<div id="igs-ctrl-bar"></div>';
    const bar = overlay.firstChild;
    await wait(0);
    assert.equal(root.parentNode, bar);
    root.querySelector('.pulse').click();
    assert.equal(root.querySelector('section').hidden, false);
    media.matches = false;
    ctrl.refresh();
    assert.equal(root.parentNode, doc.documentElement);
    media.matches = true;
    ctrl.refresh();
    assert.equal(root.parentNode, bar);
    overlay.remove();
    await wait(0);
    assert.equal(root.parentNode, doc.documentElement);
    assert.equal(root.hidden, true);
});

test('浮控透明无底，弹泡中性磨砂，音量进度同步更新', async t => {
    const { window, doc, root, panel } = setup(t);
    panel('igs-survival-welcome');
    await wait(0);
    const css = doc.getElementById(`${root.id}-style`).textContent;
    assert.doesNotMatch(css, /amber|#e09b4a|#b4a58e|#d4a259|#7aaee0|#a8cef2|#5ba4e5|accent-color|border:\s*[1-9]/i);
    assert.match(css, /100% 2px no-repeat/);
    assert.match(css, /::-webkit-slider-thumb\{[^}]*width:8px;height:8px;[^}]*border-radius:50%/);
    const pulse = root.querySelector('.pulse');
    pulse.click();
    const icon = window.getComputedStyle(pulse);
    assert.equal(icon.backgroundColor, 'rgba(0, 0, 0, 0)');
    assert.equal(icon.boxShadow, 'none');
    const pop = window.getComputedStyle(root.querySelector('section'));
    assert.equal(pop.backgroundColor, 'rgba(12, 13, 16, 0.62)');
    assert.equal(pop.borderRadius, '3px');
    assert.ok(!parseFloat(icon.borderTopWidth) && !parseFloat(pop.borderTopWidth));
    const slider = root.querySelector('input[type=range]');
    slider.value = '37';
    slider.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(slider.style.getPropertyValue('--volume'), '37%');
});

test('酒馆对勾伪元素被禁用，独立滑道、标签和原生开关均能切换并保存', async t => {
    const { window, doc, root, ctrl, panel } = setup(t);
    panel('igs-survival-welcome');
    await wait(0);
    root.querySelector('.pulse').click();
    assert.deepEqual([...root.querySelectorAll('[type=range]')].map(el => el.valueAsNumber), [16, 12, 35]);
    const tracks = root.querySelectorAll('label > input[type=checkbox][role=switch] + span.sw[aria-hidden=true]');
    assert.equal(tracks.length, 3);
    // JSDOM 不计算伪元素样式，直接验证两条选择器的覆盖优先级。
    const rules = [...doc.getElementById(`${root.id}-style`).sheet.cssRules];
    for (const pseudo of ['before', 'after']) {
        const selector = `#${root.id} input[type=checkbox]::${pseudo}`;
        const rule = rules.find(r => r.selectorText?.split(/,\s*/).includes(selector));
        for (const prop of ['content', 'display']) {
            assert.equal(rule.style.getPropertyValue(prop), 'none');
            assert.equal(rule.style.getPropertyPriority(prop), 'important');
        }
    }
    for (const track of tracks) {
        const input = track.previousElementSibling;
        const style = window.getComputedStyle(track);
        assert.deepEqual([style.width, style.height, style.borderRadius], ['26px', '14px', '7px']);
        assert.equal(window.getComputedStyle(input).opacity, '0');
        for (const [target, on] of [[track.closest('label'), false], [input, true], [track, false], [track, true]]) {
            target.click();
            assert.equal(input.checked, on);
            assert.equal(ctrl.getState().settings[input.name], on);
            assert.equal(JSON.parse(window.localStorage.getItem(key))[input.name], on);
        }
    }
});

test('极简控件独立保存三路音量与开关，外部点击和 Esc 收起；销毁后不响应旧节点与面板', async t => {
    const { window, doc, root, ctrl, panel, audio } = setup(t);
    const store = window.localStorage;
    store.setItem('igs', 'ordinary');
    assert.deepEqual(ctrl.getState().settings, {
        bgmEnabled: true, bgmVolume: 0.16, ambientEnabled: true, ambientVolume: 0.12, sfxEnabled: true, sfxVolume: 0.35,
    });
    assert.equal(root.hidden, true);
    const welcome = panel('igs-survival-welcome');
    await wait(0);
    assert.equal(root.hidden, false);
    assert.equal(root.dataset.scene, 'welcome');
    const button = root.querySelector('button');
    const pop = root.querySelector('section');
    button.click();
    assert.equal(pop.hidden, false);
    assert.deepEqual([...pop.querySelectorAll('label')].map(el => el.textContent.trim()), ['配乐', '环境', '音效']);
    const first = ctrl.getState().track;
    pop.querySelector('button').click();
    assert.notEqual(ctrl.getState().track, first);
    for (const el of pop.querySelectorAll('[type=checkbox]')) el.click();
    for (const el of pop.querySelectorAll('[type=range]')) {
        el.value = '37';
        el.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
    assert.equal(root.dataset.muted, 'true');
    const saved = JSON.parse(store.getItem(key));
    assert.deepEqual(saved, { bgmEnabled: false, bgmVolume: 0.37, ambientEnabled: false, ambientVolume: 0.37, sfxEnabled: false, sfxVolume: 0.37 });
    assert.equal(store.length, 2);
    assert.equal(store.getItem('igs'), 'ordinary');
    doc.body.click();
    assert.equal(pop.hidden, true);
    button.click();
    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(pop.hidden, true);
    welcome.dataset.acuConfiguring = '1';
    await wait(0);
    assert.equal(root.hidden, true);
    welcome.dataset.acuConfiguring = '0';
    const settings = panel('igs-unified-settings');
    await wait(0);
    assert.equal(root.hidden, true);
    settings.remove();
    await wait(0);
    assert.equal(root.hidden, false);
    ctrl.destroy();
    assert.equal(doc.querySelectorAll('[id^=igs-survival-audio-ctrl]').length, 0);
    assert.ok(audio.every(a => a.paused && !a.src));
    const count = audio.length;
    panel('igs-survival-combat-host');
    doc.dispatchEvent(new window.Event('pointerdown'));
    await wait(0);
    assert.equal(audio.length, count);
    button.click();
    assert.equal(pop.hidden, true);
    const restored = createSurvivalAudioController({ global: window });
    assert.deepEqual(restored.getState().settings, saved);
    restored.destroy();
});

test('面板栈、危机和昼夜刷新；离场停播，首次手势解锁，隐藏后暂停并恢复', async t => {
    const opts = { blocked: true };
    const { window, doc, ctrl, panel, root, audio, preview } = setup(t, opts);
    const check = async scene => { await wait(0); assert.equal(ctrl.getState().scene, scene); };
    const story = panel('igs-overlay');
    await check('story');
    assert.equal(ctrl.getState().track.id, 'peaceful-desolation');
    assert.equal(audio[0].paused, true);
    opts.blocked = false;
    doc.dispatchEvent(new window.Event('keydown'));
    assert.equal(audio[0].paused, false);
    Object.defineProperty(doc, 'hidden', { configurable: true, value: true });
    doc.dispatchEvent(new window.Event('visibilitychange'));
    await wait(230);
    assert.equal(audio[0].paused, true);
    delete doc.hidden;
    doc.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(audio[0].paused, false);
    const camp = panel('igs-survival-camp-panel');
    await check('camp_day');
    preview.clock.slot = 2;
    camp.textContent = '黄昏';
    await check('camp_night');
    preview.events = { byId: { a: { status: 'active', kind: 'urgent' } } };
    camp.textContent = '寒流';
    await check('crisis');
    preview.events.byId.a.status = 'resolved';
    preview.raids = { byId: { raid: { status: 'pending' } } };
    ctrl.refresh();
    await check('crisis');
    const expedition = panel('igs-survival-expedition-panel');
    await check('expedition');
    const spire = panel('igs-survival-spire-panel');
    await check('spire');
    const welcome = panel('igs-survival-welcome');
    await check('welcome');
    const creator = panel('igs-survival-protagonist-creator');
    await check('creator');
    preview.gameOver = { gameOver: true };
    spire.textContent = '终结';
    await check('gameover');
    const combat = panel('igs-survival-combat-host');
    await check('combat');
    combat.dataset.open = '0';
    await check('gameover');
    for (const el of [creator, welcome, spire, expedition, camp]) el.dataset.open = '0';
    await check('story');
    story.remove();
    await check('');
    assert.equal(root.hidden, true);
    await wait(330);
    assert.ok(audio.every(a => a.paused));
});

function fakeContext() {
    const starts = [];
    const ramps = [];
    const param = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {},
        linearRampToValueAtTime(value, at) { ramps.push([value, at]); }, exponentialRampToValueAtTime() {} });
    const node = () => ({ context: ctx, gain: param(), frequency: param(), Q: param(), connect() {}, disconnect() {},
        start(at) { starts.push(at); }, stop() {} });
    const ctx = {
        state: 'running', currentTime: 0, starts, ramps, sampleRate: 8000,
        createGain: node, createMediaElementSource: node, createOscillator: node, createBiquadFilter: node, createBufferSource: node,
        createBuffer: () => ({ getChannelData: () => new Float32Array(8000) }),
        createDynamicsCompressor: () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    };
    return ctx;
}

test('WebAudio 声部与三拍错峰真实调度；开关、音量与无总线降级', async t => {
    resetAudioBusForTest(() => null);
    assert.equal(playBattleSfx('battle-gun', { enabled: true, volume: 1 }), null);
    const ctx = fakeContext();
    resetAudioBusForTest(() => ctx);
    const { ctrl, panel } = setup(t);
    ctrl.setSettings({ ambientEnabled: false });
    const camp = panel('igs-survival-camp-panel');
    await wait(0);
    const combat = panel('igs-survival-combat-host');
    await wait(0);
    assert.equal(getAudioBus().ctx, ctx);
    for (const [kind, count] of [['battle-gun', 4], ['battle-gun-burst', 12], ['battle-blast', 4], ['battle-explosion', 4]]) {
        ctx.starts.length = 0;
        ctrl.playSfx(kind);
        await wait(0);
        assert.equal(ctx.starts.length, count);
        if (count === 12) assert.deepEqual([0, 4, 8].map(i => Math.round(ctx.starts[i] * 1000)), [10, 98, 186]);
    }
    ctrl.setSettings({ sfxEnabled: false });
    ctx.starts.length = 0;
    ctrl.playSfx('battle-gun');
    ctrl.setSettings({ sfxEnabled: true, sfxVolume: 0 });
    ctrl.playSfx('battle-gun');
    combat.remove();
    await wait(0);
    assert.equal(ctx.starts.length, 0);
    assert.deepEqual(ctx.ramps.filter(([value]) => value === 0.16).map(([, at]) => at), [1.4, 0.32, 1.8]);
    camp.remove();
});

test('实机战斗面板：群攻枪卡和手雷道具每个动作只击发一次，非枪械不变', async t => {
    for (const [name, kind] of [['步枪', 'battle-gun'], ['扫射', 'battle-gun-burst'], ['车载机枪', 'battle-gun-burst'],
        ['闪光弹', 'battle-blast'], ['炮台齐射', 'battle-blast'], ['长枪', ''], ['反弹', ''], ['重击', ''], ['治疗', ''], ['斩击', '']]) {
        assert.equal(combatWeaponSfx(cardStrike({ name }), name), kind);
    }
    const { window, doc, ctrl } = setup(t);
    const sounds = [];
    const host = createSurvivalCombatHost({ global: window, playSfx: kind => sounds.push(kind) });
    t.after(() => host.destroy());
    const { controller } = await host.open({
        autoStart: true, combatId: 'audioTest', supplies: { grenade: 1 },
        combatBridge: { allInjectedCards: Array.from({ length: 4 }, (_, i) => ({
            id: `gun${i}`, name: '手枪', type: 'attack', copies: 3, cost: 0, effects: [{ op: 'damage', amount: 1, target: 'all-enemies' }],
        })) },
    });
    const card = [...doc.querySelectorAll('[data-combat-act=card]')].find(n => n.textContent.includes('手枪'));
    assert.ok(card);
    controller.invoke('card', card.dataset.combatId);
    assert.ok(controller.invoke('target', 'foe_1').ok);
    assert.ok(controller.invoke('item', 'grenade').ok);
    for (let n = 0; n < 60 && !sounds.includes('battle-blast'); n++) await wait(50);
    assert.equal(ctrl.getState().scene, 'combat');
    assert.deepEqual(sounds.filter(k => /gun|blast/.test(k)), ['battle-gun', 'battle-blast']);
    host.close();
    await wait(0);
    assert.equal(ctrl.getState().scene, '');
});
