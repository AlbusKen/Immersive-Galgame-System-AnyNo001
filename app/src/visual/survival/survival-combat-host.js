// 生存版真实 IGS 卡牌战斗前端宿主：
// 直接挂载 IGS 完整 AAA 卡牌战斗面板（createCombatPanelController + combat-panel-style + fx-battle + fx-clash + fx-result），
// 让主角参与的所有战斗（远征遇敌 / 营地迎战 / 危机平息）都使用真实战斗前端进行出牌、选目标、特写、道具、托管与结算。

import { createCombatPanelController } from '../igs-ui/combat-panel.js';
import { COMBAT_PANEL_STYLE_TEXT } from '../igs-ui/combat-panel-style.js';
import { COMBAT_PANEL_SKINS } from '../igs-ui/combat-settings.js';
import { applyEnemyAtlasVars, enemyAtlasSources, enemyAtlasUrlOf, ensureEnemyAtlas, setEnemyAtlas } from '../igs-ui/combat-enemy-atlas.js';
import { BATTLE_FX_STYLE_TEXT } from '../igs-ui/fx-battle.js';
import { CLASH_STYLE_TEXT } from '../igs-ui/fx-clash.js';
import { RESULT_FX_STYLE_TEXT } from '../igs-ui/fx-result.js';
import { createSurvivalCombatSession } from '../../survival/survival-combat-session.js';
import { matchSurvivalBackground } from '../../survival/survival-bg-catalog.js';
import { enemyArtKeyFor } from '../../combat/enemy-art.js';

export const SURVIVAL_COMBAT_HOST_ID = 'igs-survival-combat-host';
export const SURVIVAL_COMBAT_HOST_STYLE_ID = 'igs-survival-combat-host-style';
export const SURVIVAL_COMBAT_CORE_STYLE_ID = 'igs-survival-combat-core-style';

const MONSTER_ENEMY_ART_KEYS = new Set([
    'beast', 'undead', 'demon', 'giant', 'golem', 'swarm', 'dragon', 'wyvern', 'serpent', 'basilisk',
    'goblin', 'slime', 'ghost', 'orc', 'lizardfolk', 'werewolf', 'mimic', 'gargoyle',
    'spider', 'bat', 'rat', 'elemental',
]);

const WASTELAND_RAIDER_PRESETS_MALE = Object.freeze([
    Object.freeze({ base: 'masc_raider', outfit: 'raider_armor', hair: 'masc_spiky', gear: 'goggles', hairColor: '#231f20' }),
    Object.freeze({ base: 'masc_broad', outfit: 'tactical_vest', hair: 'older_short', gear: 'scarf', hairColor: '#4a3528' }),
    Object.freeze({ base: 'masc_older', outfit: 'heavy_exo_vest', hair: 'messy', gear: 'eyepatch', hairColor: '#a9b0ba' }),
    Object.freeze({ base: 'masc_raider', outfit: 'fitted_jacket', hair: 'short', gear: 'bandana_mask', hairColor: '#231f20' }),
    Object.freeze({ base: 'masc_broad', outfit: 'engineer', hair: 'masc_spiky', gear: 'mask_respirator', hairColor: '#5b6355' }),
]);

const WASTELAND_RAIDER_PRESETS_FEMALE = Object.freeze([
    Object.freeze({ base: 'fem_scarred', outfit: 'raider_armor', hair: 'wolf_cut', gear: 'goggles', hairColor: '#231f20' }),
    Object.freeze({ base: 'fem_tough_tomboy', outfit: 'tactical_vest', hair: 'pixie_short', gear: 'scarf', hairColor: '#4a3528' }),
]);

function hashRaiderName(str) {
    let h = 2166136261 >>> 0;
    const text = String(str || '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

export function isMonsterEnemyArtKey(artKey) {
    return MONSTER_ENEMY_ART_KEYS.has(String(artKey || '').trim());
}

export function buildWastelandRaiderRecipe(name, foe = null) {
    const clean = String(name || '废土暴徒').trim() || '废土暴徒';
    const artKey = enemyArtKeyFor({ art: foe?.art, name: clean, tier: foe?.tier });
    const isFemale = artKey.endsWith('-f');
    const h = hashRaiderName(clean);
    let preset;
    if (isFemale) {
        preset = WASTELAND_RAIDER_PRESETS_FEMALE[h % WASTELAND_RAIDER_PRESETS_FEMALE.length];
    } else if (/纵火|爆破|燃烧/.test(clean)) {
        preset = { base: 'masc_raider', outfit: 'engineer', hair: 'messy', gear: 'mask_respirator', hairColor: '#4a3528' };
    } else if (/哨兵|斥候|狙击|探子/.test(clean)) {
        preset = { base: 'masc_young', outfit: 'scout', hair: 'short', gear: 'bandana_mask', hairColor: '#231f20' };
    } else if (foe?.tier === 'boss' || /头目|首领|老大|帮主/.test(clean)) {
        preset = { base: 'masc_raider', outfit: 'raider_armor', hair: 'masc_spiky', gear: 'eyepatch', hairColor: '#231f20' };
    } else {
        preset = WASTELAND_RAIDER_PRESETS_MALE[h % WASTELAND_RAIDER_PRESETS_MALE.length];
    }
    const picks = {
        base: preset.base,
        outfit: preset.outfit,
        hair: preset.hair,
        gear: preset.gear,
        ...(preset.hair === 'wolf_cut' ? { hair_back: 'wolf_cut_back' } : {}),
    };
    return {
        kitId: 'wasteland-v2',
        kitVersion: '1.1.1',
        seed: `raider:${clean}`,
        picks,
        palette: { hair: preset.hairColor },
    };
}

const HOST_WRAPPER_CSS = `
#${SURVIVAL_COMBAT_HOST_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483120;
  display: none;
  overflow: hidden;
  background: #0d1014;
  isolation: isolate;
}
#${SURVIVAL_COMBAT_HOST_ID}[data-open="1"] {
  display: block;
}
#${SURVIVAL_COMBAT_HOST_ID} > .igs-sc-backdrop {
  position: absolute;
  inset: 0;
  z-index: 0;
  background-color: #101317;
  background-size: cover;
  background-position: center center;
  background-repeat: no-repeat;
  filter: brightness(0.62) saturate(0.92);
  pointer-events: none;
}
#${SURVIVAL_COMBAT_HOST_ID} .igs-combat-field {
  padding-top: 26px;
}
#${SURVIVAL_COMBAT_HOST_ID} .igs-combat-side.is-enemy {
  margin-top: 8px;
}
#${SURVIVAL_COMBAT_HOST_ID} #igs-combat-panel .igs-combat-hand {
  position: relative;
  padding-bottom: 26px;
}
#${SURVIVAL_COMBAT_HOST_ID} #igs-combat-panel .igs-combat-hand::after {
  content: '点击或拖曳卡牌施放 · 选定目标即生效';
  position: absolute;
  left: 50%;
  bottom: 3px;
  transform: translateX(-50%);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: rgba(214, 224, 238, 0.62);
  pointer-events: none;
  white-space: nowrap;
}
`.trim();

function buildHostScopedCombatCss() {
    const raw = [
        COMBAT_PANEL_STYLE_TEXT,
        BATTLE_FX_STYLE_TEXT,
        CLASH_STYLE_TEXT,
        RESULT_FX_STYLE_TEXT,
    ].join('\n');
    // 官方战斗样式（初始方案）以 #igs-overlay 为祖先作用域；
    // 在独立全屏宿主 #igs-survival-combat-host 内运行时将 #igs-overlay 重写为宿主 ID，确保布局、卡扇、演出与结算 100% 生效。
    return raw.replace(/#igs-overlay\b/g, `#${SURVIVAL_COMBAT_HOST_ID}`);
}

export function createSurvivalCombatHost({
    global = globalThis.window || globalThis,
    draftsStore = null,
    combatOutbox = null,
    combatLedger = null,
    getScope = null,
    spriteProvider = null,
    survivalBgCache = null,
    getCombatSettings = null,
    onCombatSettled = null,
    getHandoffPhase = null,
} = {}) {
    let hostEl = null;
    let backdropEl = null;
    let controller = null;
    let activeSession = null;
    let activeMeta = null;
    let currentBackdropUrl = '';
    let isOpen = false;
    let destroyed = false;
    const portraitMap = new Map();
    const enemyRecipeMap = new Map();
    const knownPortraitNames = new Set();
    const portraitSubscribers = new Set();

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function resolveCombatSkin() {
        try {
            const raw = typeof getCombatSettings === 'function' ? getCombatSettings() : null;
            const skin = String(raw?.skin || '').trim();
            if (COMBAT_PANEL_SKINS.includes(skin)) return skin;
        } catch { /* ignore */ }
        return 'initial';
    }

    function ensureStyles(d) {
        if (!d || !d.head) return;
        if (!d.getElementById(SURVIVAL_COMBAT_HOST_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = SURVIVAL_COMBAT_HOST_STYLE_ID;
            st.textContent = HOST_WRAPPER_CSS;
            d.head.appendChild(st);
        }
        // 无条件挂载重写至 #igs-survival-combat-host 作用域的官方战斗样式，避免 #igs-style 的 #igs-overlay 作用域不命中
        if (!d.getElementById(SURVIVAL_COMBAT_CORE_STYLE_ID)) {
            const core = d.createElement('style');
            core.id = SURVIVAL_COMBAT_CORE_STYLE_ID;
            core.textContent = buildHostScopedCombatCss();
            d.head.appendChild(core);
        }
        // 兜底挂载随包分发的敌人图集（urban / western / wuxia），无需手动下载即可渲染荒原野兽与怪物立绘
        try {
            const mgr = ensureEnemyAtlas(global);
            if (mgr && !enemyAtlasUrlOf('urban')) {
                const baseUrlFn = mgr.url.bind(mgr);
                const wrapped = {
                    ...mgr,
                    url: (theme) => baseUrlFn(theme) || (enemyAtlasSources(theme)[0] || ''),
                };
                setEnemyAtlas(wrapped);
                applyEnemyAtlasVars(d.documentElement, wrapped);
            }
        } catch { /* ignore */ }
    }

    function handleKeyDown(ev) {
        if (!isOpen || !controller) return;
        if (ev?.key !== 'Escape') return;
        if (controller.cancelSelection?.()) {
            ev.preventDefault?.();
            return;
        }
        const snap = activeSession ? activeSession.state() : null;
        const inActiveBattle = Boolean(snap && (snap.status === 'active' || snap.status === 'running') && !snap.battle?.outcome);
        if (inActiveBattle) {
            ev.preventDefault?.();
            return;
        }
        ev.preventDefault?.();
        close();
    }

    function bindEscape(on) {
        if (!global || typeof global.addEventListener !== 'function') return;
        try {
            if (on) global.addEventListener('keydown', handleKeyDown, true);
            else global.removeEventListener('keydown', handleKeyDown, true);
        } catch { /* ignore */ }
    }

    function notifyPortraits() {
        for (const fn of [...portraitSubscribers]) {
            try { fn(); } catch { /* ignore */ }
        }
    }

    function resolvePortraitUrl(name) {
        const key = String(name || '').trim();
        if (!key || !knownPortraitNames.has(key)) return '';
        if (portraitMap.has(key)) return portraitMap.get(key) || '';
        if (spriteProvider && typeof spriteProvider.resolveSync === 'function') {
            try {
                const raiderRecipe = enemyRecipeMap.get(key) || null;
                const sync = raiderRecipe
                    ? spriteProvider.resolveSync(key, '愤怒', { recipe: raiderRecipe, ignoreManual: true })
                    : spriteProvider.resolveSync(key, '紧张');
                if (sync?.url) {
                    portraitMap.set(key, sync.url);
                    return sync.url;
                }
            } catch { /* ignore */ }
        }
        return '';
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        ensureStyles(d);
        if (!hostEl) {
            hostEl = d.createElement('div');
            hostEl.id = SURVIVAL_COMBAT_HOST_ID;
            hostEl.setAttribute('data-open', '0');
            hostEl.setAttribute('data-combat-theme', 'wasteland');
            backdropEl = d.createElement('div');
            backdropEl.className = 'igs-sc-backdrop';
            hostEl.appendChild(backdropEl);
            (d.documentElement || d.body).appendChild(hostEl);
        }
        if (!controller) {
            controller = createCombatPanelController(d, {
                global,
                getSession: () => activeSession,
                skin: () => resolveCombatSkin(),
                resolvePortrait: (name) => resolvePortraitUrl(name),
                subscribePortraits: (handler) => {
                    if (typeof handler !== 'function') return () => {};
                    portraitSubscribers.add(handler);
                    return () => { portraitSubscribers.delete(handler); };
                },
                getCombatBackdrop: () => currentBackdropUrl,
                getCombatExpansion: () => {
                    const base = typeof getCombatSettings === 'function' ? (getCombatSettings() || {}) : {};
                    return {
                        ...base,
                        enabled: true,
                        skin: resolveCombatSkin(),
                        lines: { show: base?.lines?.show !== false, tts: false },
                    };
                },
                getUserName: () => activeMeta?.heroName || '主角',
                storage: global?.localStorage,
                breathing: () => true,
                onClose: ({ dismissed } = {}) => {
                    // 若战斗已决出胜负而玩家点了右上角关闭（dismissed===true），也自动补交战报，避免胜果丢失
                    const sess = activeSession;
                    if (dismissed && sess && sess.state()?.status === 'ended') {
                        void sess.finish({ allowIncompleteFlip: true }).catch(() => {});
                    }
                    isOpen = false;
                    bindEscape(false);
                    if (hostEl) hostEl.setAttribute('data-open', '0');
                },
            });
        }
        return hostEl;
    }

    async function prewarmPortraits({ protagonist, allies = [], foeUnits = [], survivorsById = null } = {}) {
        knownPortraitNames.clear();
        enemyRecipeMap.clear();
        const tasks = [];
        const resolveOne = (name, emotion, ctx = {}) => {
            const key = String(name || '').trim();
            if (!key) return;
            knownPortraitNames.add(key);
            if (!spriteProvider || typeof spriteProvider.resolveAsync !== 'function') return;
            tasks.push(
                Promise.resolve(spriteProvider.resolveAsync(key, emotion, ctx))
                    .then((res) => {
                        if (res?.url) portraitMap.set(key, res.url);
                    })
                    .catch(() => {}),
            );
        };

        if (protagonist?.name) resolveOne(protagonist.name, '紧张', { survivor: protagonist });
        for (const ally of Array.isArray(allies) ? allies : []) {
            if (ally?.name) resolveOne(ally.name, '紧张', { survivor: ally });
        }
        // 敌方立绘分流：
        // 1) 营地已登记具名幸存者（如叛乱/暗杀事件）使用其档案缝合立绘；
        // 2) 非怪物类通用废土人类匪徒，若 spriteProvider 可用，以确定性废土匪徒多层配方实时缝合，告别都市西装特工/迷彩兵；
        // 3) 野兽/丧尸/变异体等怪物槽位继续走 IGS 怪物图集。
        const allSurvs = survivorsById ? Object.values(survivorsById) : [];
        for (const foe of Array.isArray(foeUnits) ? foeUnits : []) {
            const name = String(foe?.name || '').trim();
            if (!name) continue;
            const matched = allSurvs.find((s) => s && s.name && (s.name === name || name.startsWith(`${s.name}（`)));
            if (matched) {
                resolveOne(name, '愤怒', { survivor: matched });
                continue;
            }
            const artKey = enemyArtKeyFor({ art: foe?.art, name, tier: foe?.tier });
            if (isMonsterEnemyArtKey(artKey)) continue;
            if (spriteProvider && typeof spriteProvider.resolveAsync === 'function') {
                const recipe = buildWastelandRaiderRecipe(name, foe);
                enemyRecipeMap.set(name, recipe);
                resolveOne(name, '愤怒', { recipe, ignoreManual: true });
            }
        }
        await Promise.all(tasks);
    }

    async function open({
        kind = 'expedition',
        combatId = `cbt_${Date.now()}`,
        encounterTitle = '',
        enemyName = '废土暴徒',
        enemyThreat = 18,
        enemyList = null,
        defenseBonus = 0,
        campDefense = null,
        battleBuff = null,
        tacticalBag = null,
        tacticalPackage = null,
        combatBridge = null,
        highDanger = false,
        threatId = null,
        incidentId = null,
        cornerstones = [],
        playerName = '主角',
        playerSurvivor = null,
        heroLedgerView = null,
        allies = [],
        survivorsById = null,
        medsAvailable = 0,
        destName = '',
        canEscape = true,
        autoStart = false,
    } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el || !controller) return { ok: false, reason: 'dom-unavailable' };

        // 若此前有未关的面板，先收口
        if (controller.isOpen()) {
            controller.close();
        }
        if (activeSession) {
            try { activeSession.dispose(); } catch { /* ignore */ }
            activeSession = null;
        }
        portraitMap.clear();

        const protagonist = playerSurvivor && typeof playerSurvivor === 'object'
            ? { ...playerSurvivor, name: playerSurvivor.name || playerName }
            : { id: 'lead', name: String(playerName || '主角'), status: 'member' };

        const bgMatch = matchSurvivalBackground(
            { scene: `${destName || ''} ${encounterTitle || ''} ${enemyName || ''} ${kind === 'raid' ? '营地 铁锈帮 袭击 交火' : '废土 战斗'}` },
            { campEstablished: kind === 'raid' || kind === 'incident' },
        );
        currentBackdropUrl = bgMatch?.url || '';
        if (backdropEl) {
            if (currentBackdropUrl && survivalBgCache && typeof survivalBgCache.applyBackground === 'function') {
                void survivalBgCache.applyBackground(backdropEl, currentBackdropUrl);
            } else {
                backdropEl.style.backgroundImage = currentBackdropUrl ? `url("${currentBackdropUrl}")` : '';
            }
        }

        const session = createSurvivalCombatSession({
            kind,
            combatId,
            encounterTitle,
            enemyName,
            enemyThreat,
            enemyList,
            defenseBonus,
            campDefense,
            battleBuff,
            tacticalBag,
            tacticalPackage,
            combatBridge,
            highDanger,
            cornerstones,
            protagonist,
            heroLedgerView,
            combatLedger: combatLedger || null,
            getAnchorTurnId: async () => {
                try {
                    const scope = typeof getScope === 'function' ? await getScope() : null;
                    return scope?.headTurnId || 'root';
                } catch { return 'root'; }
            },
            allies,
            medsAvailable,
            canEscape,
            onCommitReport: async (reportOp, summary) => {
                const scope = typeof getScope === 'function' ? await getScope() : null;
                if (draftsStore && typeof draftsStore.enqueueOp === 'function' && scope) {
                    const committedIds = [];
                    const rollbackEnqueued = async () => {
                        if (typeof draftsStore.removeOp !== 'function') return;
                        for (let i = committedIds.length - 1; i >= 0; i -= 1) {
                            try {
                                await draftsStore.removeOp(scope, committedIds[i]);
                            } catch { /* ignore rollback error */ }
                        }
                    };
                    const enq = await draftsStore.enqueueOp(scope, reportOp, { source: 'survival-combat-frontend' });
                    if (enq && enq.ok === false) return enq;
                    if (enq?.id) committedIds.push(enq.id);

                    const followUps = [];
                    if (threatId && (reportOp.outcome === 'victory' || reportOp.outcome === 'defeat')) {
                        followUps.push({
                            op: {
                                v: 1,
                                op: 'threat-resolve',
                                threatId: String(threatId),
                                mode: reportOp.outcome === 'victory' ? 'combat-victory' : 'combat-defeat',
                            },
                            source: 'survival-combat-threat-resolve',
                            fallbackReason: 'threat-resolve-enqueue-failed',
                        });
                    }
                    if (incidentId && reportOp.outcome === 'victory') {
                        followUps.push({
                            op: {
                                v: 1,
                                op: 'incident-resolve',
                                incidentId: String(incidentId),
                                resolution: 'combat-victory',
                            },
                            source: 'survival-combat-incident-resolve',
                            fallbackReason: 'incident-resolve-enqueue-failed',
                        });
                    }

                    for (const item of followUps) {
                        try {
                            const followEnq = await draftsStore.enqueueOp(scope, item.op, { source: item.source });
                            if (followEnq && followEnq.ok === false) {
                                await rollbackEnqueued();
                                return {
                                    ok: false,
                                    reason: followEnq.reason || item.fallbackReason,
                                    message: followEnq.message || followEnq.reason || item.fallbackReason,
                                };
                            }
                            if (followEnq?.id) committedIds.push(followEnq.id);
                        } catch (err) {
                            await rollbackEnqueued();
                            const message = String(err?.message || err || item.fallbackReason);
                            return {
                                ok: false,
                                reason: item.fallbackReason,
                                message,
                            };
                        }
                    }
                }
                if (combatOutbox && typeof combatOutbox.write === 'function') {
                    try {
                        await combatOutbox.write(
                            { combatId: reportOp.combatId, turnId: scope?.headTurnId || 'root' },
                            'igsCombat',
                            { kind, combatId: reportOp.combatId, status: 'settled', report: reportOp },
                        );
                    } catch { /* ignore */ }
                }
                if (typeof onCombatSettled === 'function') {
                    // 战报已入草稿，结算即完成；后续交接失败不得重发战报。
                    void Promise.resolve().then(() => onCombatSettled(reportOp, summary)).then((result) => {
                        if (result?.ok === false) {
                            throw Object.assign(new Error(result.error?.message || result.message || result.reason), { phase: result.phase });
                        }
                    }).catch((err) => {
                        const guidance = (getHandoffPhase?.() || err?.phase) === 'failed'
                            ? '请使用段落重试入口。' : '可继续行动。';
                        global?.toastr?.error?.(
                            `战报已保存，下一段交接失败：${err?.message || String(err)}。${guidance}`,
                            '战报交接失败',
                        );
                    });
                }
                return { ok: true };
            },
        });

        const meta = session.getMeta();
        activeSession = session;
        activeMeta = {
            combatId: meta.combatId,
            kind,
            heroName: protagonist.name || '主角',
            encounterTitle: meta.title,
        };

        const foeUnits = (meta.setup?.units || []).filter((u) => u.side === 'enemy');
        await prewarmPortraits({ protagonist, allies, foeUnits, survivorsById });

        isOpen = true;
        el.setAttribute('data-open', '1');
        bindEscape(true);

        const openRes = controller.open(el, {
            preview: {
                encounter: meta.title,
                tier: meta.start.tier,
                hero: protagonist.name,
                enemies: meta.start.enemies,
            },
        });
        if (!openRes?.ok) {
            isOpen = false;
            el.setAttribute('data-open', '0');
            bindEscape(false);
            return openRes;
        }

        notifyPortraits();

        if (autoStart) {
            controller.invoke('start');
        }

        return {
            ok: true,
            combatId: meta.combatId,
            session,
            controller,
        };
    }

    function close() {
        if (controller && controller.isOpen()) {
            controller.close();
        }
        isOpen = false;
        bindEscape(false);
        if (hostEl) hostEl.setAttribute('data-open', '0');
        return { ok: true };
    }

    function getState() {
        const snap = activeSession ? activeSession.state() : null;
        return {
            open: isOpen,
            combatId: activeMeta?.combatId || null,
            kind: activeMeta?.kind || null,
            status: snap?.status || 'idle',
            outcome: snap?.battle?.outcome || null,
            turn: snap?.battle?.turn || 0,
        };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        close();
        if (activeSession) {
            try { activeSession.dispose(); } catch { /* ignore */ }
            activeSession = null;
        }
        if (controller) {
            try { controller.dispose(); } catch { /* ignore */ }
            controller = null;
        }
        portraitSubscribers.clear();
        portraitMap.clear();
        if (hostEl) {
            hostEl.remove();
            hostEl = null;
            backdropEl = null;
        }
    }

    return {
        open,
        close,
        getState,
        getController: () => controller,
        getSession: () => activeSession,
        destroy,
    };
}
