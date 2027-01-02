// 生存版真实 IGS 卡牌战斗前端宿主：
// 直接挂载 IGS 完整 AAA 卡牌战斗面板（createCombatPanelController + combat-panel-style + fx-battle + fx-clash + fx-result），
// 让主角参与的所有战斗（远征遇敌 / 营地迎战 / 危机平息）都使用真实战斗前端进行出牌、选目标、特写、道具、托管与结算。

import { createCombatPanelController } from '../igs-ui/combat-panel.js';
import { COMBAT_PANEL_STYLE_TEXT } from '../igs-ui/combat-panel-style.js';
import { COMBAT_PANEL_SKINS } from '../igs-ui/combat-settings.js';
import { getRenderQuality } from '../igs-ui/render-quality.js';
import { applyEnemyAtlasVars, enemyAtlasSources, enemyAtlasUrlOf, ensureEnemyAtlas, setEnemyAtlas } from '../igs-ui/combat-enemy-atlas.js';
import { BATTLE_FX_STYLE_TEXT } from '../igs-ui/fx-battle.js';
import { CLASH_STYLE_TEXT } from '../igs-ui/fx-clash.js';
import { RESULT_FX_STYLE_TEXT } from '../igs-ui/fx-result.js';
import { SURVIVAL_ENEMY_PORTRAIT_IDS, SURVIVAL_ENEMY_PORTRAIT_OPTIONS, SURVIVAL_ENEMY_PORTRAITS,
    survivalEnemySpriteRecipe } from '../../survival/survival-enemy-assets.js';
import { createSurvivalCombatSession, planSurvivalEnemies } from '../../survival/survival-combat-session.js';
import { distinctEnemyNames, validEnemyNames, validateOp } from '../../survival/turn-journal/ops-schema.js';
import { matchSurvivalBackground } from '../../survival/survival-bg-catalog.js';
import { enemyArtKeyFor } from '../../combat/enemy-art.js';
import { rewardCardView } from '../../combat/reward-cards.js';
import { describeEffects, describeKeywords } from '../igs-ui/combat-card-art.js';
import { IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';

export const SURVIVAL_COMBAT_HOST_ID = 'igs-survival-combat-host';
export const SURVIVAL_COMBAT_HOST_STYLE_ID = 'igs-survival-combat-host-style';
export const SURVIVAL_COMBAT_CORE_STYLE_ID = 'igs-survival-combat-core-style';

// 仅由生存宿主注入，原版面板不引用废土素材。
const KO_NOISE = new URL('../../../assets/survival-camp/noise-gray.webp', import.meta.url).href;
const DOG_ART = Object.freeze({
    idle: new URL('../../../assets/survival-camp/dog-idle.webp', import.meta.url).href,
    guard: new URL('../../../assets/survival-camp/dog-guard.webp', import.meta.url).href,
    pounce: new URL('../../../assets/survival-camp/dog-pounce.webp', import.meta.url).href,
    mark: new URL('../../../assets/survival-camp/mark-dog.webp', import.meta.url).href,
    offline: new URL('../../../assets/survival-camp/mark-dog-offline.webp', import.meta.url).href,
    bite: new URL('../../../assets/survival-camp/bite-scar.webp', import.meta.url).href,
});

// 只认本场已分配的非人立绘。登记幸存者、人类兵种和未知立绘不凭名字推断。
const FOE_VOICES = new Map([
    ['growl', 'medium', 'feral-hound'], ['growl', 'small', 'rad-ratpack'],
    ['screech', 'small', 'carrion-flock'], ['chitter', 'medium', 'mutant-crawler'],
    ['hiss', 'medium', 'sewer-leecher'], ['growl', 'giant', 'brood-behemoth'],
    ['mech', 'small', 'shock-drone'], ['mech', 'medium', 'rogue-drone', 'rail-turret'],
    ['mech', 'large', 'zero-juggernaut'],
    ['groan', 'medium', 'acid-ghoul', 'blind-stalker', 'lab-aberration'],
    ['groan', 'large', 'fused-specimen'], ['whisper', 'medium', 'ash-anomaly', 'signal-wraith'],
].flatMap(([kind, size, ...ids]) => ids.map(id => [`enemy-${id}`, { kind, size }])));

const MONSTER_ENEMY_ART_KEYS = new Set([
    'beast', 'undead', 'demon', 'giant', 'golem', 'swarm', 'dragon', 'wyvern', 'serpent', 'basilisk',
    'goblin', 'slime', 'ghost', 'orc', 'lizardfolk', 'werewolf', 'mimic', 'gargoyle',
    'spider', 'bat', 'rat', 'elemental',
]);

const WASTELAND_RAIDER_PRESETS_MALE = Object.freeze([
    Object.freeze({ base: 'masc_raider', outfit: 'raider_armor', hair: 'masc_spiky', gear: 'goggles', hairColor: '#231f20' }),
    Object.freeze({ base: 'masc_broad', outfit: 'guard_uniform', hair: 'older_short', gear: 'scarf', hairColor: '#4a3528' }),
    Object.freeze({ base: 'masc_older', outfit: 'heavy_exo_vest', hair: 'messy', gear: 'eyepatch', hairColor: '#a9b0ba' }),
    Object.freeze({ base: 'masc_raider', outfit: 'trench_coat', hair: 'short', gear: 'bandana_mask', hairColor: '#231f20' }),
    Object.freeze({ base: 'masc_broad', outfit: 'engineer', hair: 'masc_spiky', gear: 'mask_respirator', hairColor: '#5b6355' }),
]);

const WASTELAND_RAIDER_PRESETS_FEMALE = Object.freeze([
    Object.freeze({ base: 'fem_scarred', outfit: 'fitted_jacket', hair: 'wolf_cut', gear: 'goggles', hairColor: '#231f20' }),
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

export function buildWastelandRaiderRecipe(name, foe = null, kit = null, { seed = name, slotIndex = 0, usedBases } = {}) {
    if (kit?.kitId === 'wasteland-v3') {
        return survivalEnemySpriteRecipe({ sprite: foe?.sprite, seed, slotIndex, usedBases, kit });
    }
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
        preset = { base: 'masc_young', outfit: 'parka', hair: 'short', gear: 'bandana_mask', hairColor: '#231f20' };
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
        gender: isFemale ? 'fem' : 'masc',
        picks,
        palette: { hair: preset.hairColor },
    };
}

function survivorFor(name, survivors) {
    return survivors.find(s => s?.name && (s.name === name || name?.startsWith(`${s.name}（`)));
}

function enemyInput({ nodeId, encounterTitle, plan: { slots, pools, roster } }) {
    const templates = Object.fromEntries(Object.entries(pools).map(([tier, items]) =>
        [tier, items.map(({ code, text }) => [code, text])]));
    return { nodeId, encounterTitle, count: slots.length, slots: slots.map(({ name, tier }) => ({ name, tier })), roster, templates };
}

function enemyProposals(enemies, { slots, pools }) {
    if (!Array.isArray(enemies) || enemies.length !== slots.length || !validEnemyNames(enemies)) return null;
    return enemies.map(({ name, templateCode, portraitId }, i) => ({
        name: name.trim(),
        ...(pools[slots[i].tier].some(item => item.code === templateCode) ? { templateCode } : {}),
        ...(SURVIVAL_ENEMY_PORTRAIT_IDS.includes(portraitId) ? { portraitId } : {}),
    }));
}

async function requestEnemyPlans({ llm, state, plans, leaseKey, signal, current }) {
    if (!llm || !plans.length || signal.aborted) return null;
    const { ring, biome } = plans[0].plan;
    const batch = Boolean(plans[0].nodeId);
    const nodes = plans.map(enemyInput);
    const entities = [biome, ...nodes.flatMap(n => [n.encounterTitle, ...n.slots.map(s => s.name)])];
    const prompt = {
        recall: { state, entities, query: [`第${ring}环`, ...entities].filter(Boolean).join(' ') },
        system: '按槽位顺序编组硬核诡异废土敌人，结合地貌、事件和本环名册，人数不变、名称不重复。'
            + (batch ? '逐节点使用各自的模板池，为每个 nodeId 返回一队，以实际 nodeId 作键。' : '')
            + `只输出严格JSON：{"${batch ? 'nodeId' : 'enemies'}":[{"name":"兵种名","templateCode":"同tier编码","portraitId":"专属ID"}]}。`
            + '从 portraits 中按中文标签为每个敌人选择最贴切的 portraitId，同队不得重复。',
        user: JSON.stringify({ ring, biome, ...(batch ? { nodes } : nodes[0]), portraits: SURVIVAL_ENEMY_PORTRAIT_OPTIONS }),
    };
    // 每个实际请求的节点沿用原单场预算（单场 plans.length === 1）。
    const maxTokens = 900 * plans.length;
    const maxChars = 8000 * plans.length;
    const opts = { signal, shouldStart: () => !signal.aborted && (!current || current()), leaseKey, max_tokens: maxTokens };
    let cancel;
    const aborted = new Promise(resolve => { cancel = () => resolve(null); });
    signal.addEventListener('abort', cancel, { once: true });
    try {
        const raw = await Promise.race([aborted, typeof llm === 'function' ? llm(prompt, opts) : llm.request(prompt, opts)]);
        if (!raw || signal.aborted || raw.length > maxChars) return null;
        const reply = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const result = {};
        for (const { plan, nodeId } of plans) {
            const enemies = enemyProposals(reply[nodeId || 'enemies'], plan);
            if (!enemies) return null;
            if (!batch) return enemies.map(e => ({ ...e, artMode: 'portrait' }));
            if (!distinctEnemyNames(enemies)) return null;
            result[nodeId] = enemies;
        }
        return result;
    } catch { return null; }
    finally { signal.removeEventListener('abort', cancel); }
}

export async function requestExpeditionEnemies({ nodes, state, ...options }) {
    const survivors = Object.values(state.survivors.byId);
    const plans = nodes.filter(n => !survivorFor(n.enemyName, survivors)).map(({ nodeId, encounterTitle, ...enemy }) => ({
        nodeId, encounterTitle, plan: planSurvivalEnemies({ ...enemy, kind: 'expedition', generate: true }),
    }));
    return requestEnemyPlans({ ...options, state, plans });
}

export async function requestSurvivalEnemies({ llm, state, plan, encounterTitle, signal, timeoutMs = 6000 }) {
    if (!llm || signal?.aborted) return null;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, timeoutMs);
    try {
        return await requestEnemyPlans({ llm, state, plans: [{ plan, encounterTitle }],
            leaseKey: 'survival-enemies', signal: controller.signal });
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

const PANEL = `#${SURVIVAL_COMBAT_HOST_ID} #igs-combat-panel`;
const WASTELAND_PANEL = `#${SURVIVAL_COMBAT_HOST_ID}[data-combat-theme="wasteland"] #igs-combat-panel`;
const SETTLEMENT = `${PANEL}:has(.igs-combat-result, .igs-combat-main[data-status="send-failed"])`;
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
/* 战前徽章以线型区分难度。独立宿主不加载阅读器的对话皮肤。 */
${WASTELAND_PANEL} {
  --entry-ink:#eceae4;
  --entry-coal:#202225;
}
${WASTELAND_PANEL} .igs-combat-lobby-tier {
  color:var(--entry-ink); background:var(--entry-coal);
  border:1px solid var(--entry-ink); box-shadow:0 3px 8px rgba(0,0,0,.4);
}
${WASTELAND_PANEL} .igs-combat-lobby[data-tier="elite"] .igs-combat-lobby-tier { border-inline-width:3px; }
${WASTELAND_PANEL} .igs-combat-lobby[data-tier="boss"] .igs-combat-lobby-tier { border:3px double var(--entry-ink); }
${WASTELAND_PANEL} .igs-event-allies {
  display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px; overflow:auto;
  max-height:22vh; padding:8px; background:var(--entry-coal); color:var(--entry-ink);
  border-block:1px solid #505255; font-size:14px;
}
${WASTELAND_PANEL} .igs-event-allies strong { padding-inline:6px; font-size:14px; }
@media (max-width:480px) {
  ${WASTELAND_PANEL} .igs-event-allies {
    flex-wrap:nowrap; justify-content:flex-start; overflow-x:auto; overflow-y:hidden;
    white-space:nowrap; gap:4px; padding:6px 4px; scrollbar-width:thin;
  }
  ${WASTELAND_PANEL} .igs-event-allies > * { flex:none; }
  ${WASTELAND_PANEL} .igs-event-allies > strong { padding-inline:2px; }
  ${WASTELAND_PANEL} .igs-event-allies > button[data-event-ally] { padding-inline:3px; max-width:none; }
}
${WASTELAND_PANEL} .igs-event-allies button {
  min-height:40px; max-width:100%; overflow-wrap:anywhere; padding:5px 10px;
  border:1px solid #797a7b; border-radius:4px; background:#303235; color:var(--entry-ink);
  font:inherit; line-height:1.35; cursor:pointer; box-shadow:none; text-shadow:none;
}
${WASTELAND_PANEL} .igs-event-allies button[aria-pressed="true"] {
  background:var(--entry-ink); border-color:var(--entry-ink); color:var(--entry-coal); font-weight:700;
}
${WASTELAND_PANEL} .igs-event-allies button:disabled {
  background:transparent; color:#b8b9b8; border-color:#494b4d; cursor:not-allowed;
}
${WASTELAND_PANEL} .igs-event-allies button:enabled:is(:hover,:focus-visible) {
  outline:2px solid var(--entry-ink); outline-offset:1px;
}
${WASTELAND_PANEL} .igs-combat-plate em[data-tag="boss"] { background:#48262a; color:var(--entry-ink); }
/* 开战大字与随后出现的遭遇横幅分别使用两套演出变量，不改常规出牌和受击配色。 */
${WASTELAND_PANEL} .igs-combat-opening { --ct:var(--entry-coal); }
${WASTELAND_PANEL} .igs-combat-opening .igs-combat-cutin-band { border-block:1px solid rgba(236,234,228,.5); }
${WASTELAND_PANEL} :is(.igs-fx-battle-encounter,.igs-fx-battle-plate) {
  --igs-battle-accent:var(--entry-ink);
  --igs-bt-ink:var(--entry-ink);
  --igs-bt-wipe:var(--entry-coal);
}
${WASTELAND_PANEL}:has(.igs-fx-battle-encounter) .igs-combat-float.is-buff {
  color:var(--entry-ink); text-shadow:0 2px 4px rgba(0,0,0,.94);
}
#${SURVIVAL_COMBAT_HOST_ID} .igs-combat-field {
  padding-top: 26px;
}
#${SURVIVAL_COMBAT_HOST_ID} .igs-combat-side.is-enemy {
  margin-top: 8px;
}
@media (max-width:720px), (orientation:landscape) and (max-height:430px) {
  ${PANEL} .igs-combat-hp-value { font-size:11px; }
  ${PANEL} .igs-combat-turn .igs-combat-btn,
  ${PANEL} .igs-combat-res-item { min-height:40px; min-width:40px; }
  ${PANEL} .igs-combat-foot .igs-combat-hero { flex-wrap:wrap; justify-content:center; row-gap:2px; }
  ${PANEL} .igs-combat-dock { gap:6px; align-self:end; }
  ${PANEL} .igs-combat-turn-btns { gap:14px; }
  /* 手牌保留拖动命中区，五张平铺，费用移到插画上。 */
  ${PANEL} .igs-combat-hand { padding:4px 0; align-items:stretch; }
  ${PANEL} .igs-combat-hand .igs-combat-card {
    --igs-card-w:min(104px,calc((100% - 12px) / 5));
    min-height:0; padding:4px 3px; gap:3px; transform:none;
  }
  ${PANEL} .igs-combat-hand .igs-combat-card + .igs-combat-card {
    margin-left:min(3px,calc((100% - var(--fan-n,1) * var(--igs-card-w)) / max(1,var(--fan-n,2) - 1)));
  }
  ${PANEL} .igs-combat-hand .igs-combat-card:is(:focus-visible,.is-hover,.is-chosen,.is-selected) { transform:translateY(-8px); }
  ${PANEL} .igs-combat-hand .igs-combat-card-hit { height:8px; }
  ${PANEL} .igs-combat-card-name {
    padding:0; font-size:12px; letter-spacing:0; line-height:16px; min-height:16px;
    white-space:normal; overflow-wrap:anywhere; text-align:center;
  }
  ${PANEL} .igs-combat-card-cost { left:4px; top:4px; width:18px; height:18px; font-size:12px; }
  ${PANEL} .igs-combat-card-art { order:-1; height:30px; padding-left:12px; }
  ${PANEL} .igs-combat-card-text {
    display:block; -webkit-line-clamp:unset; line-clamp:unset; overflow-wrap:anywhere; font-size:11px; line-height:1.3;
  }
}
@media (orientation:portrait) and (max-width:720px) {
  ${PANEL} .igs-combat-main[data-status="battle"] { padding-inline:4px; }
  ${PANEL} .igs-combat-dock { flex-wrap:wrap; }
  ${PANEL} .igs-combat-foot:has(.is-escape-armed) { grid-template-areas:"hero hero" "hand hand" "dock dock" "turn turn"; }
}
@media (orientation:landscape) and (max-height:430px) {
  ${PANEL}:has(.igs-combat-field) .igs-combat-head { padding-block:0; min-height:40px; }
  ${PANEL} .igs-combat-track { --dot:16px; }
  ${PANEL} .igs-combat-main[data-status="battle"] { gap:2px; padding:0 6px 4px; }
  ${PANEL} .igs-combat-field { padding:0; }
  ${PANEL} .igs-combat-field .igs-combat-side { margin:0; }
  ${PANEL} .igs-combat-field .igs-combat-unit { --u-w:112px; }
  ${PANEL} .igs-combat-main:has(.igs-combat-side.is-ally) { --team-space:38px; --team-width:clamp(178px,32vw,290px); }
  ${PANEL} .igs-ally-orders button[data-combat-act] { min-width:40px; min-height:40px; padding-block:2px; }
  ${PANEL} .igs-combat-field .igs-combat-portrait,
  ${PANEL} .igs-combat-field .igs-combat-portrait img { height:clamp(32px,calc(60dvh - 140px - var(--team-space,0px)),112px); }
  ${PANEL} .igs-combat-foot:not(.is-ended) {
    grid-template-columns:var(--team-width,min(25vw,216px)) minmax(0,1fr) auto;
    grid-template-areas:"hero hand dock" "hero hand turn"; gap:4px; padding:0;
  }
  ${PANEL} .igs-combat-foot .igs-combat-hero { gap:2px 4px; }
  ${PANEL} .igs-combat-hero > .igs-combat-side.is-ally { flex:1 1 0; gap:4px; }
  ${PANEL} .igs-combat-hero .igs-combat-side.is-ally .igs-combat-unit { flex:1 1 0; max-width:66px; }
  ${PANEL} .igs-combat-hero .igs-combat-unit { --u-w:clamp(52px,calc(50dvh - 100px),86px); }
  ${PANEL} .igs-combat-hero .igs-combat-unit-name { padding-inline:3px; font-size:11px; }
  ${PANEL} .igs-combat-hero .igs-combat-hp { margin-top:0; gap:2px; }
  ${PANEL} .igs-combat-hero .igs-combat-unit-info { margin-top:0; }
  ${PANEL} .igs-combat-hero-figure { margin:0; --orb:28px; }
  ${PANEL} .igs-combat-hero-figure:has(.igs-combat-controls) { margin-left:32px; }
  ${PANEL} .igs-combat-hero-figure:has(.igs-combat-trait-ring) { margin-right:40px; }
  ${PANEL} .igs-combat-turn { gap:2px; }
  ${PANEL} .igs-combat-turn-btns { display:contents; }
  ${PANEL} .igs-combat-turn .igs-combat-btn { margin:0; }
  ${PANEL} .igs-combat-turn [data-combat-act="escape"] { order:-1; }
  ${PANEL} .igs-combat-card-art { height:20px; }
  ${PANEL} .igs-combat-card-type { font-size:11px; line-height:1; }
  ${PANEL} .igs-combat-card-emblem svg { height:18px; width:18px; }
}
@media (orientation:landscape) and (max-width:600px) and (max-height:340px) {
  ${PANEL} .igs-combat-main:has(.igs-combat-side.is-ally) { --team-width:160px; }
  ${PANEL} .igs-combat-hand .igs-combat-card { padding-inline:2px; }
  ${PANEL} .igs-combat-main:has(.igs-ally-orders) .igs-combat-field .igs-combat-unit-info { line-height:1.25; }
  ${PANEL} .igs-combat-main:has(.igs-ally-orders) .igs-combat-field .igs-combat-hp { margin-top:0; }
}
/* 策略窗在敌方场地与我方底栏之间独占一行，不覆盖血条或手牌。 */
${WASTELAND_PANEL} .igs-ally-orders:not([hidden]) {
  display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:6px;
  align-self:center; flex:none; box-sizing:border-box; width:min(100%,520px); padding:10px;
  background:var(--entry-coal); color:var(--entry-ink); border-radius:6px;
  box-shadow:0 6px 20px #0009; font:400 15px/1.4 ${IGS_UI_FONT_SERIF};
}
${WASTELAND_PANEL}:not([data-igs-combat-reduced]) .igs-ally-orders:not([hidden]) {
  animation:igs-combat-feat-in .16s ease-out;
}
${WASTELAND_PANEL} .igs-ally-orders strong {
  grid-column:1/-1; text-align:center; font-size:16px; letter-spacing:.1em;
}
${WASTELAND_PANEL} .igs-ally-orders button {
  appearance:none; border:none; border-radius:4px; background:#383a3c; box-shadow:none;
  font:inherit; color:inherit; cursor:pointer; white-space:nowrap; min-width:0; min-height:44px; padding:0;
}
${WASTELAND_PANEL} .igs-ally-orders button:is(:hover,:focus-visible) {
  outline:2px solid var(--entry-ink); outline-offset:1px;
}
${WASTELAND_PANEL} .igs-ally-orders button[aria-pressed="true"] {
  background:var(--entry-ink); color:var(--entry-coal); font-weight:700;
}
@media (max-width:340px) {
  ${WASTELAND_PANEL} .igs-ally-orders:not([hidden]) { grid-template-columns:repeat(3,minmax(0,1fr)); }
}
@media (orientation:landscape) and (max-height:430px) {
  ${WASTELAND_PANEL} .igs-ally-orders:not([hidden]) {
    grid-template-columns:auto repeat(6,minmax(0,1fr)); width:min(100%,660px); gap:4px; align-items:center; padding:4px;
  }
  ${WASTELAND_PANEL} .igs-ally-orders strong { grid-column:auto; font-size:13px; }
}
${PANEL} .igs-ally-plan {
  color:#c4d6e3; font:400 12px/1.5 ${IGS_UI_FONT_SERIF}; text-shadow:0 1px 5px #06101a;
  white-space:nowrap; align-self:center; pointer-events:none;
}
${PANEL} .igs-fx-battle-vignette { display: none; }
${SETTLEMENT} {
  --igs-cb-ink:#f0ebe1; --igs-cb-ink-soft:#a5b1bd; --igs-cb-warm:#9ec2d8;
  --gutter:clamp(16px,4vw,64px);
  background:radial-gradient(ellipse at 40% 20%,transparent,rgba(5,8,12,.64)),
    linear-gradient(180deg,rgba(9,12,16,.78),#0b0f14 62%);
}
${SETTLEMENT} :is(.igs-fx-battle-plate, .igs-fx-battle-encounter, .igs-combat-opening) { display: none; }
${SETTLEMENT} .igs-combat-head { background:none; padding-inline:var(--gutter); }
${SETTLEMENT} .igs-combat-title { font-size:12px; color:#96a2ae; font-weight:400; }
${SETTLEMENT} .igs-combat-icon-btn { font:14px ${IGS_UI_FONT_SERIF}; background:none; }
${SETTLEMENT} .igs-combat-icon-btn svg { display:none; }
${SETTLEMENT} .igs-combat-icon-btn::after { content:attr(aria-label); }
${SETTLEMENT} .igs-combat-main { padding:0 var(--gutter) 16px; }
${PANEL} .igs-combat-result {
  display:flex; flex-direction:column; align-items:stretch; justify-content:flex-start;
  gap:clamp(10px,2cqh,24px); overflow:visible; padding:0;
}
${PANEL} .igs-combat-result-head { place-items:start; padding:0; }
${PANEL} .igs-combat-result-title {
  font:500 clamp(28px,5.5cqh,46px)/1.2 ${IGS_UI_FONT_SERIF}; color:#f0ebe1;
  letter-spacing:.12em; padding:0; text-shadow:0 4px 24px rgba(0,0,0,.85);
}
${PANEL} .igs-combat-result-title::before, ${PANEL} .igs-combat-feat::before,
${PANEL} .igs-combat-loot-card::after,
${PANEL} :is(.igs-combat-result-rays,.igs-combat-result-sparks,.igs-combat-loot-burst,.igs-combat-loot-sparks,.igs-combat-loot-ring,.igs-combat-loot-pillar) { display:none; }
${PANEL} .igs-combat-result[data-outcome="victory"] .igs-combat-portrait { display:none; }
${PANEL} .igs-combat-result > .igs-combat-result-team, ${PANEL} .igs-combat-feats {
  align-self:stretch; justify-content:flex-start; flex-wrap:wrap; margin:0;
}
${PANEL} .igs-combat-result[data-outcome="victory"] .igs-combat-result-figure { width:auto; align-items:flex-start; }
${PANEL} .igs-combat-result-figure figcaption { flex-direction:row; gap:6px; text-shadow:none; }
${PANEL} .igs-combat-feat { padding:0; }
${PANEL} .igs-combat-loot { align-self:stretch; align-items:stretch; gap:14px; }
${PANEL} .igs-combat-survival-summary { gap:4px 24px; align-items:baseline; }
${PANEL} .igs-combat-survival-summary .igs-combat-chip, ${PANEL} .igs-combat-main .igs-combat-send-hint {
  background:none; box-shadow:none; text-shadow:none; padding:0; margin:0;
  color:#aab6c1; line-height:1.6; letter-spacing:.06em;
}
${PANEL} .igs-combat-survival-summary [data-survival-points] { color:#9ec2d8; }
${PANEL} .igs-combat-loot-cap { color:#96a2ae; font-weight:400; }
${PANEL} .igs-combat-loot-row {
  display:grid; grid-template-columns:repeat(var(--n),minmax(0,1fr)); gap:clamp(8px,1.6cqw,24px);
}
${PANEL} .igs-combat-loot-card {
  width:100%; min-width:0; aspect-ratio:auto; border-radius:0; border:0;
  background:linear-gradient(180deg,rgba(158,194,216,.055),rgba(14,20,28,.22) 55%,rgba(9,13,18,.06));
}
${PANEL} .igs-combat-loot-card::before {
  content:''; position:absolute; top:0; left:0; right:0; height:1px; opacity:.72;
  color:var(--rar); background-image:linear-gradient(90deg,transparent,currentColor,transparent);
}
${PANEL} .igs-combat-loot-card.is-chosen { transform:none; }
${PANEL} .igs-combat-loot-card.is-dim { opacity:.75; }
${PANEL} .igs-combat-loot-card:is(:hover,:focus-visible,.is-chosen) {
  background-image:linear-gradient(180deg,rgba(158,194,216,.11),rgba(14,20,28,.22) 55%,rgba(9,13,18,.06));
  opacity:1; box-shadow:inset 0 -18px 26px -24px rgba(158,194,216,.38);
}
${PANEL} .igs-combat-loot-card:is(:hover,:focus-visible,.is-chosen)::before {
  opacity:1; filter:brightness(1.25) drop-shadow(0 1px 4px currentColor);
}
${PANEL} .igs-combat-loot-card :is(.igs-combat-loot-back,.igs-combat-loot-face) {
  position:relative; display:flex; flex-direction:column; justify-content:center; gap:12px;
  box-sizing:border-box; height:100%; min-height:clamp(156px,33cqh,332px); padding:clamp(12px,2cqw,26px);
  overflow:visible; overflow-wrap:anywhere; border-radius:0; background:none; box-shadow:none;
}
${PANEL} .igs-combat-loot-card.is-face .igs-combat-loot-back { display:none; }
${PANEL} .igs-combat-loot-back::before { content:'翻开'; color:#b7c3ce; letter-spacing:.16em; font:18px ${IGS_UI_FONT_SERIF}; }
${PANEL} .igs-combat-loot-tag { font-weight:400; color:#9baaba; letter-spacing:.16em; }
${PANEL} .igs-combat-loot-name, ${PANEL} .igs-combat-loot-detail-name {
  font:500 clamp(18px,2cqw,26px)/1.35 ${IGS_UI_FONT_SERIF}; color:#f0ebe1; letter-spacing:.1em;
}
${PANEL} .igs-combat-loot-face .igs-combat-loot-effect, ${PANEL} .igs-combat-loot-detail-effect {
  color:#d4cfc4; font-size:14px; line-height:1.8;
}
${PANEL} .igs-combat-loot-origin { display:block; overflow-wrap:anywhere; color:#8996a3; }
/* 控制器将单卡详情移至面板根部；用正常布局承接按钮，避免绝对定位遮住返回或在矮屏被裁掉。 */
${PANEL} > .igs-combat-loot-detail[role="region"] {
  position:relative; inset:auto; visibility:visible; flex:none; width:100%; max-width:none; max-height:40%;
  padding:8px var(--gutter) 16px; border-radius:0; background:none; box-shadow:none; text-shadow:none; backdrop-filter:none;
}
${PANEL} > .igs-combat-loot-detail .igs-combat-loot-detail-text[hidden] { display:none; }
${PANEL} :is(.igs-combat-loot-tools,.igs-combat-loot-detail-tools), ${PANEL} .igs-combat-result > .igs-combat-actions {
  align-self:stretch; justify-content:flex-end; align-items:center; gap:8px 18px; margin-top:0;
}
${SETTLEMENT} .igs-combat-btn {
  background:none; border:0; border-radius:0; box-shadow:none; color:#9ba7b2;
  font:400 14px/1.4 ${IGS_UI_FONT_SERIF}; letter-spacing:.1em; text-shadow:none;
}
${SETTLEMENT} .igs-combat-btn.is-primary {
  font-size:clamp(18px,2.4cqh,22px); font-weight:500; color:#f0ebe1; letter-spacing:.16em;
  background:linear-gradient(90deg,transparent,rgba(224,168,96,.78),transparent) center bottom 2px / 100% 1px no-repeat;
}
${SETTLEMENT} .igs-combat-btn:not(:disabled):hover { color:#b9dcf2; }
@media (max-width:680px) {
  ${PANEL} .igs-combat-loot-row { grid-template-columns:repeat(2,minmax(0,1fr)); }
  ${PANEL} .igs-combat-loot-card :is(.igs-combat-loot-back,.igs-combat-loot-face) { min-height:128px; }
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

// 原面板每次替换 body 子节点，并把单卡详情挂到面板根。只补全快照已翻开的牌，
// 复用原按钮与事件委托，不重抽、不代选、不触碰结算账本。
function presentSurvivalLoot(panel, flip) {
    const detail = panel.querySelector('.igs-combat-loot-detail-text');
    const cards = panel.querySelectorAll('.igs-combat-loot-row > .igs-combat-loot-card');
    for (const { slot, position, chosen } of flip?.cards || []) {
        if (!slot) continue;
        const face = cards[position]?.querySelector('.igs-combat-loot-face');
        if (!face) continue;
        const name = face.querySelector('.igs-combat-loot-name');
        if (!name) continue;
        let text = slot.gear?.description || slot.item?.description;
        if (chosen && detail) {
            const tag = face.querySelector('.igs-combat-loot-tag');
            name.textContent = detail.querySelector('.igs-combat-loot-detail-name')?.textContent || name.textContent;
            if (tag) tag.textContent = detail.querySelector('.igs-combat-loot-detail-meta')?.textContent || tag.textContent;
            text = detail.querySelector('.igs-combat-loot-detail-effect')?.textContent;
            detail.hidden = Boolean(text);
        } else if (slot.kind === 'card') {
            const card = rewardCardView(slot, 0);
            text = [describeKeywords(card), describeEffects(card.effects)].filter(Boolean).join('；');
        }
        if (text) {
            const effect = panel.ownerDocument.createElement('span');
            effect.className = 'igs-combat-loot-effect';
            effect.textContent = text;
            cards[position].setAttribute('aria-description', text);
            name.after(effect);
        }
    }
    const finish = panel.querySelector('.igs-combat-result[data-outcome="victory"] [data-combat-act="finish"]');
    if (finish?.textContent === '发送战报') {
        const kind = flip?.cards?.find(c => c.chosen)?.slot?.kind;
        finish.textContent = ['gear', 'item', 'keepsake'].includes(kind) ? '收入背包' : '确认返回';
    }
}

// 复用生存宿主的面板重绘回调；通用大厅继续负责已上阵角色的立绘、名牌和血量。
function presentEventAllies(panel, team, toggle) {
    const actions = panel.querySelector('.igs-combat-lobby > .igs-combat-actions');
    if (!actions || !team.candidates.length || panel.querySelector('.igs-event-allies')) return;
    const doc = panel.ownerDocument;
    const row = doc.createElement('div');
    row.className = 'igs-event-allies';
    const label = doc.createElement('strong');
    label.textContent = `陪同 ${team.picked.length}/${team.limit}`;
    row.append(label);
    for (const { id, name, reason } of team.candidates) {
        const picked = team.picked.includes(id);
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.eventAlly = id;
        button.setAttribute('aria-pressed', String(picked));
        button.disabled = Boolean(reason) || (!picked && team.picked.length >= team.limit);
        button.textContent = reason ? `${name} · ${reason}` : `${picked ? '−' : '＋'} ${name}`;
        button.setAttribute('aria-label', reason ? button.textContent : `${picked ? '移除' : '添加'}陪同：${name}`);
        button.onclick = () => toggle(id);
        row.append(button);
    }
    actions.before(row);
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
    playSfx = null,
    onCombatSettled = null,
    getHandoffPhase = null,
} = {}) {
    let hostEl = null;
    let settlementObserver = null;
    function disconnectSettlementObserver() {
        settlementObserver?.disconnect();
        settlementObserver = null;
    }

    let backdropEl = null;
    let controller = null;
    let activeSession = null;
    let opening = null;
    let activeMeta = null;
    let currentBackdropUrl = '';
    let isOpen = false;
    let destroyed = false;
    const portraitMap = new Map();
    const knownPortraitNames = new Set();
    const foeVoices = new Map();
    const foeMotions = new Map();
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
                const sync = spriteProvider.resolveSync(key, '紧张');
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
            const motion = global.matchMedia?.('(prefers-reduced-motion: reduce)');
            controller = createCombatPanelController(d, {
                global,
                minionArt: DOG_ART,
                survivalFeedback: true,
                koNoise: KO_NOISE,
                creatureVoiceOf: name => foeVoices.get(name),
                foeMotionOf: name => foeMotions.get(name),
                reducedMotion: motion && (() => motion.matches),
                playSfx,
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
                    disconnectSettlementObserver();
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

    async function warmPortrait(survivor, signal, name = survivor?.name?.slice(0, 20), emotion = '紧张') {
        if (!name) return;
        knownPortraitNames.add(name);
        if (portraitMap.has(name)) return;
        try {
            const res = await spriteProvider?.resolveAsync?.(name, emotion, { survivor });
            if (!signal.aborted && res?.url) portraitMap.set(name, res.url);
        } catch { /* 沿用大厅的占位头像 */ }
    }

    async function prewarmPortraits({ protagonist, allies, foeUnits, slots, signal }) {
        knownPortraitNames.clear();
        foeVoices.clear();
        foeMotions.clear();
        const tasks = [warmPortrait(protagonist, signal, protagonist.name)];
        for (const ally of Array.isArray(allies) ? allies : []) {
            tasks.push(warmPortrait(ally, signal));
        }
        for (const [slotIndex, foe] of foeUnits.entries()) {
            const survivor = slots[slotIndex].survivor;
            if (survivor) {
                foeMotions.set(foe.name, 'human');
                tasks.push(warmPortrait(survivor, signal, foe.name, '愤怒'));
            } else {
                knownPortraitNames.add(foe.name);
                const voice = FOE_VOICES.get(foe.portraitId);
                // 非人沿用声线分类；登记幸存者与图册中其余人类兵种挥砍，未知图不猜。
                if (voice) {
                    foeVoices.set(foe.name, voice);
                    foeMotions.set(foe.name, voice.kind === 'mech' ? 'mech' : 'beast');
                } else if (Object.hasOwn(SURVIVAL_ENEMY_PORTRAITS, foe.portraitId)) foeMotions.set(foe.name, 'human');
                portraitMap.set(foe.name, SURVIVAL_ENEMY_PORTRAITS[foe.portraitId]);
            }
        }
        await Promise.all(tasks);
    }

    async function open({
        kind = 'expedition',
        difficulty = 'standard',
        combatId = `cbt_${Date.now()}`,
        eventSegment = null,
        encounterTitle = '',
        enemyName = '废土暴徒',
        enemyThreat = 18,
        enemyList = null,
        llm, ring, biome, resolveRewardCards, survivalState,
        defenseBonus = 0,
        campDefense = null,
        battleBuff = null,
        tacticalBag = null,
        tacticalPackage = null,
        supplies = null,
        tacticalSupplies = null,
        combatBridge = null,
        highDanger = false,
        threatId = null,
        incidentId = null,
        cornerstones = [],
        playerName = '主角',
        playerSurvivor = null,
        heroLedgerView = null,
        allies = [],
        getEventCamp = null,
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
        opening?.abort();
        opening = new AbortController();
        const { signal } = opening;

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

        const survivors = Object.values(survivorsById || {});
        // 只认遭遇原始名单，副模型起名撞上营地熟人也不能借用其档案。
        const registered = enemyList?.length
            ? enemyList.slice(0, 3).map(e => survivorFor(e?.name || enemyName, survivors))
            : [survivorFor(enemyName, survivors)];
        const fixedSurvivor = registered.some(Boolean);
        const generate = !fixedSurvivor && Boolean(llm);
        const enemyPlan = planSurvivalEnemies({ kind, combatId, enemyName, enemyThreat, enemyList, tacticalPackage,
            ring, biome, fixedSurvivor, generate });
        for (const [i, slot] of enemyPlan.slots.entries()) if (registered[i]) slot.survivor = registered[i];
        // 预生成仅是名称与外观提案，不能作为明确名单改变预算；战术包仍按开战槽位截取或追加腐尸。
        const run = kind === 'expedition' && !fixedSurvivor && !enemyList?.length
            && Object.values(survivalState?.expeditions?.byId || {}).find(e => e.spire && e.pendingEncounter?.combatId === combatId);
        // 撤离伏击也指向当前层，但没有守卫的 nodeId，不能误用上一战的提案。
        const node = run?.nodes?.[run.pendingEncounter.nodeIndex];
        const prepared = node && node.id === run.pendingEncounter.nodeId ? node.enemies : null;
        const llmEnemies = prepared ?? (generate
            ? await requestSurvivalEnemies({ llm, state: survivalState, plan: enemyPlan, encounterTitle, signal }) : null);
        if (signal.aborted) return { ok: false, reason: 'request-stale' };
        const session = createSurvivalCombatSession({
            enemyPlan, llmEnemies, biome, resolveRewardCards,
            portraitNames: [protagonist.name, ...(getEventCamp ? survivors.filter(s => !registered.includes(s)) : allies || [])
                .map(a => a?.name?.slice(0, 20))],
            getEventCamp,
            kind,
            difficulty,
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
            supplies,
            tacticalSupplies,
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
                if (eventSegment && (!scope || eventSegment.scopeKey !== `${scope.sessionId}|${scope.branchId}`)) {
                    return { ok: false, reason: 'scope-changed' };
                }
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
                    // 旧 v1 日志拒收新字段；只在写入边界降级，战报回调与 outbox 保留实际消耗。
                    const { consumedSupplies, ...legacyReport } = reportOp;
                    const journalOp = consumedSupplies && validateOp(reportOp).field === 'consumedSupplies' ? legacyReport : reportOp;
                    const enq = await draftsStore.enqueueOp(scope, journalOp, { source: 'survival-combat-frontend' });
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
                    void Promise.resolve().then(() => onCombatSettled(reportOp, summary, eventSegment)).then((result) => {
                        if (result?.ok === false) {
                            throw Object.assign(new Error(result.error?.message || result.message || result.reason), { phase: result.phase });
                        }
                    }).catch((err) => {
                        const guidance = (getHandoffPhase?.(eventSegment) || err?.phase) === 'failed'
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
            eventSegment,
            kind,
            heroName: protagonist.name || '主角',
            encounterTitle: meta.title,
        };

        const foeUnits = (meta.setup?.units || []).filter((u) => u.side === 'enemy');
        const picked = meta.lobby.accompaniment?.picked.map(id => getEventCamp()?.survivors?.byId?.[id]) || allies;
        await prewarmPortraits({ protagonist, allies: picked, foeUnits, slots: enemyPlan.slots, signal });
        if (signal.aborted) return { ok: false, reason: 'request-stale' };

        isOpen = true;
        // 独立宿主不继承阅读器的画质属性，只读取已解析档位，不重设全局偏好。
        if (getRenderQuality() === 'low') el.setAttribute('data-igs-quality', 'low');
        else el.removeAttribute('data-igs-quality');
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

        disconnectSettlementObserver();
        const panel = el.querySelector('#igs-combat-panel');
        function toggle(id) {
            if (signal.aborted || session !== activeSession || !isOpen) return;
            const result = session.toggleEventAlly(id);
            if (result.ok && session.state().lobby.accompaniment.picked.includes(id)) {
                void warmPortrait(getEventCamp()?.survivors?.byId?.[id], signal).then(() => {
                    if (!signal.aborted) notifyPortraits();
                });
            }
            controller.refresh();
            drawAllies();
        }
        function drawAllies() {
            presentEventAllies(panel, session.state().lobby.accompaniment, toggle);
        }
        const body = panel.querySelector('.igs-combat-body');
        if (getEventCamp) drawAllies();
        settlementObserver = new panel.ownerDocument.defaultView.MutationObserver(() => {
            if (getEventCamp && body.querySelector('.igs-combat-lobby')) drawAllies();
            if (panel.querySelector('.igs-combat-result, .igs-combat-loot')) presentSurvivalLoot(panel, session.state().flip);
        });
        settlementObserver.observe(body, { childList: true });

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
        opening?.abort();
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
            eventSegment: activeMeta?.eventSegment || null,
            status: snap?.status || 'idle',
            outcome: snap?.battle?.outcome || null,
            turn: snap?.battle?.turn || 0,
        };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        disconnectSettlementObserver();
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
