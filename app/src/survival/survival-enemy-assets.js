import { hash32 } from '../combat/random.js';
import { WASTELAND_V3_MANIFEST } from './sprite/wasteland-v3-manifest.js';
import { filterPartsForGender, filterPartsForRig } from './sprite/recipe.js';

// 保留字面量路径，构建时统一改写为生存版资源地址。
export const SURVIVAL_ENEMY_PORTRAITS = Object.freeze({
    'enemy-feral-hound': new URL('../../assets/survival-enemies/enemy-feral-hound.webp', import.meta.url).href,
    'enemy-acid-ghoul': new URL('../../assets/survival-enemies/enemy-acid-ghoul.webp', import.meta.url).href,
    'enemy-raider-bruiser': new URL('../../assets/survival-enemies/enemy-raider-bruiser.webp', import.meta.url).href,
    'enemy-raider-sniper': new URL('../../assets/survival-enemies/enemy-raider-sniper.webp', import.meta.url).href,
    'enemy-raider-pyro': new URL('../../assets/survival-enemies/enemy-raider-pyro.webp', import.meta.url).href,
    'enemy-raider-boss': new URL('../../assets/survival-enemies/enemy-raider-boss.webp', import.meta.url).href,
    'enemy-mutant-crawler': new URL('../../assets/survival-enemies/enemy-mutant-crawler.webp', import.meta.url).href,
    'enemy-rogue-drone': new URL('../../assets/survival-enemies/enemy-rogue-drone.webp', import.meta.url).href,
    'enemy-hazmat-cleaner': new URL('../../assets/survival-enemies/enemy-hazmat-cleaner.webp', import.meta.url).href,
    'enemy-exo-enforcer': new URL('../../assets/survival-enemies/enemy-exo-enforcer.webp', import.meta.url).href,
    'enemy-blind-stalker': new URL('../../assets/survival-enemies/enemy-blind-stalker.webp', import.meta.url).href,
    'enemy-lab-aberration': new URL('../../assets/survival-enemies/enemy-lab-aberration.webp', import.meta.url).href,
    'enemy-ash-anomaly': new URL('../../assets/survival-enemies/enemy-ash-anomaly.webp', import.meta.url).href,
    'enemy-brood-behemoth': new URL('../../assets/survival-enemies/enemy-brood-behemoth.webp', import.meta.url).href,
    'enemy-bounty-rifleman': new URL('../../assets/survival-enemies/enemy-bounty-rifleman.webp', import.meta.url).href,
    'enemy-carrion-flock': new URL('../../assets/survival-enemies/enemy-carrion-flock.webp', import.meta.url).href,
    'enemy-fused-specimen': new URL('../../assets/survival-enemies/enemy-fused-specimen.webp', import.meta.url).href,
    'enemy-rad-ratpack': new URL('../../assets/survival-enemies/enemy-rad-ratpack.webp', import.meta.url).href,
    'enemy-raider-biker': new URL('../../assets/survival-enemies/enemy-raider-biker.webp', import.meta.url).href,
    'enemy-raider-crossbow': new URL('../../assets/survival-enemies/enemy-raider-crossbow.webp', import.meta.url).href,
    'enemy-raider-grenadier': new URL('../../assets/survival-enemies/enemy-raider-grenadier.webp', import.meta.url).href,
    'enemy-raider-shield': new URL('../../assets/survival-enemies/enemy-raider-shield.webp', import.meta.url).href,
    'enemy-rail-guard': new URL('../../assets/survival-enemies/enemy-rail-guard.webp', import.meta.url).href,
    'enemy-rail-turret': new URL('../../assets/survival-enemies/enemy-rail-turret.webp', import.meta.url).href,
    'enemy-scav-knife': new URL('../../assets/survival-enemies/enemy-scav-knife.webp', import.meta.url).href,
    'enemy-scav-shotgun': new URL('../../assets/survival-enemies/enemy-scav-shotgun.webp', import.meta.url).href,
    'enemy-sewer-leecher': new URL('../../assets/survival-enemies/enemy-sewer-leecher.webp', import.meta.url).href,
    'enemy-shock-drone': new URL('../../assets/survival-enemies/enemy-shock-drone.webp', import.meta.url).href,
    'enemy-signal-wraith': new URL('../../assets/survival-enemies/enemy-signal-wraith.webp', import.meta.url).href,
    'enemy-zero-juggernaut': new URL('../../assets/survival-enemies/enemy-zero-juggernaut.webp', import.meta.url).href,
});
export const SURVIVAL_ENEMY_PORTRAIT_IDS = Object.freeze(Object.keys(SURVIVAL_ENEMY_PORTRAITS));

// 每环先抽当地常见种，再由同环其余兵种补齐；同一队不重复抽取。
// 两环的腐尸共用同一张专属图。末列用于同队撞图时挑选同类替补。
const RINGS = {
    1: [
        ['灰狗蒙面摸哨', /forest|ambush|林|伏击/, 'enemy-scav-knife', 'human'],
        ['流窜土枪手', /urban|industrial|城|厂/, 'enemy-scav-shotgun', 'human'],
        ['铁锈摩托突击手', /highway|industrial|公路|工业/, 'enemy-raider-biker', 'human'],
        ['荒原女弩手', /forest|ambush|林|伏击/, 'enemy-raider-crossbow', 'human'],
        ['畸变荒原腐狼', /forest|highway|林|荒野|公路/, 'enemy-feral-hound', 'beast'],
        ['游荡辐射腐尸', /clinic|bunker|urban|医院|废墟|地堡/, 'enemy-acid-ghoul', 'mutant'],
        ['废墟辐射巨鼠群', /urban|sewer|metro|废墟|下水道|地铁/, 'enemy-rad-ratpack', 'beast'],
        ['腐食变异秃鸦群', /forest|highway|林|公路/, 'enemy-carrion-flock', 'beast'],
    ],
    2: [
        ['铁锈重甲打手', /industrial|urban|工业|城/, 'enemy-raider-bruiser', 'human'],
        ['铁锈焊盾重卫', /industrial|bunker|工业|地堡/, 'enemy-raider-shield', 'human'],
        ['荒原狙击哨', /highway|ambush|forest|公路|伏击|林/, 'enemy-raider-sniper', 'human'],
        ['废土纵火爆破手', /industrial|highway|工业|公路/, 'enemy-raider-pyro', 'human'],
        ['荒原掷弹狂徒', /urban|ambush|城|伏击/, 'enemy-raider-grenadier', 'human'],
        ['黑市赏金枪手', /urban|ambush|黑市|伏击/, 'enemy-bounty-rifleman', 'human'],
        ['铁轨公社闸口护卫', /rail|metro|urban|地铁|轨道/, 'enemy-rail-guard', 'human'],
        ['铁锈帮头目', /industrial|ambush|工业|伏击/, 'enemy-raider-boss', 'human'],
        ['废墟甲壳变异虫', /sewer|pipe|underground|forest|管网|地下|林/, 'enemy-mutant-crawler', 'beast'],
        ['辐射酸液巨尸', /clinic|sewer|pipe|underground|医院|管网|地下/, 'enemy-acid-ghoul', 'mutant'],
        ['管网毒囊爬行者', /sewer|pipe|underground|管网|地下/, 'enemy-sewer-leecher', 'beast'],
        ['巡逻电击无人机', /industrial|urban|工业|城/, 'enemy-shock-drone', 'machine'],
        ['失控轨行机枪塔', /rail|metro|地铁|轨道/, 'enemy-rail-turret', 'machine'],
        ['暴走旧世警备机兵', /industrial|bunker|rail|工业|地堡|轨道/, 'enemy-rogue-drone', 'machine'],
    ],
    3: [
        ['零号局防化收容兵', /clinic|lab|bunker|医院|实验室|地堡/, 'enemy-hazmat-cleaner', 'human'],
        ['失控外骨骼处刑卫', /industrial|bunker|urban|工业|地堡|城/, 'enemy-exo-enforcer', 'human'],
        ['禁区盲眼声呐猎手', /metro|underground|ambush|forest|地铁|地下|林/, 'enemy-blind-stalker', 'mutant'],
        ['旧世地下实验体', /lab|clinic|underground|实验室|医院|地下/, 'enemy-lab-aberration', 'mutant'],
        ['灰烬磁暴异常体', /ash|storm|highway|灰烬|磁暴|公路/, 'enemy-ash-anomaly', 'anomaly'],
        ['静默回声异常影', /ash|metro|underground|灰烬|地铁|地下/, 'enemy-signal-wraith', 'anomaly'],
        ['管网孢雾母巢巨兽', /sewer|pipe|metro|forest|管网|地铁|林/, 'enemy-brood-behemoth', 'beast'],
        ['失控融合实验体', /lab|clinic|实验室|医院/, 'enemy-fused-specimen', 'mutant'],
        ['零号协议重型处刑机', /industrial|bunker|rail|工业|地堡|轨道/, 'enemy-zero-juggernaut', 'machine'],
    ],
};
const rows = Object.values(RINGS).flat();
const catalog = new Map(rows.map(([name, , id]) => [name, id]));
const groups = new Map(rows.map(([, , id, group]) => [id, group]));
export const SURVIVAL_ENEMY_PORTRAIT_OPTIONS = SURVIVAL_ENEMY_PORTRAIT_IDS.map(portraitId => ({
    portraitId, label: rows.filter(row => row[2] === portraitId).map(([name]) => name).join('/'),
}));
export const isSurvivalEnemyName = name => catalog.has(name);

export function survivalEnemyRoster({ ring, biome = '', seed }) {
    const rows = RINGS[ring];
    const place = String(biome).toLowerCase();
    const score = ([name, habitat]) => (habitat.test(place) ? 0 : 2 ** 32) + hash32(`${seed}|${place}|${name}`);
    return [...rows].sort((a, b) => score(a) - score(b)).map(([name]) => name);
}

const ALIASES = [
    [/处刑机|零号协议/, 'enemy-zero-juggernaut'], [/回声|异常影/, 'enemy-signal-wraith'],
    [/融合实验体|融合体/, 'enemy-fused-specimen'], [/毒囊|爬行|水蛭/, 'enemy-sewer-leecher'],
    [/机枪塔|炮塔/, 'enemy-rail-turret'], [/无人机/, 'enemy-shock-drone'],
    [/鼠/, 'enemy-rad-ratpack'], [/鸦/, 'enemy-carrion-flock'],
    [/焊盾|盾卫/, 'enemy-raider-shield'], [/掷弹|榴弹/, 'enemy-raider-grenadier'],
    [/赏金/, 'enemy-bounty-rifleman'], [/闸卫|闸口|铁轨公社/, 'enemy-rail-guard'],
    [/摩托|机车/, 'enemy-raider-biker'], [/弩/, 'enemy-raider-crossbow'],
    [/散弹|霰弹|土枪|猎枪/, 'enemy-scav-shotgun'],
    [/母巢|孢雾|巨兽/, 'enemy-brood-behemoth'], [/盲眼|声呐/, 'enemy-blind-stalker'],
    [/实验体|实验怪/, 'enemy-lab-aberration'], [/磁暴|异常体/, 'enemy-ash-anomaly'],
    [/外骨骼|处刑卫/, 'enemy-exo-enforcer'], [/防化|收容兵/, 'enemy-hazmat-cleaner'],
    [/机兵|警备机|机器人/, 'enemy-rogue-drone'], [/甲壳|虫|蜘蛛/, 'enemy-mutant-crawler'],
    [/尸|感染者/, 'enemy-acid-ghoul'], [/腐狼|野狼|巨犬|猎犬|潜伏犬|畸变犬/, 'enemy-feral-hound'],
    [/狙击|神枪手/, 'enemy-raider-sniper'], [/纵火|爆破/, 'enemy-raider-pyro'],
    [/重甲|重装打手/, 'enemy-raider-bruiser'], [/头目|帮主|匪首|首领/, 'enemy-raider-boss'],
    [/刀|摸哨/, 'enemy-scav-knife'],
];
const TYPE_IDS = new Map([['beast', 'enemy-feral-hound'], ['undead', 'enemy-acid-ghoul'],
    ['golem', 'enemy-rogue-drone'], ['swarm', 'enemy-mutant-crawler'], ['giant', 'enemy-brood-behemoth']]);

export function survivalEnemyPortraitId({ name, portraitId, art, type, ring, usedPortraits } = {}, used = usedPortraits) {
    const local = RINGS[ring] || RINGS[1];
    const preferred = SURVIVAL_ENEMY_PORTRAIT_IDS.includes(portraitId) ? portraitId
        : catalog.get(name) || ALIASES.find(([re]) => re.test(name))?.[1] || TYPE_IDS.get(type || art) || local[0][2];
    if (!used?.has(preferred)) return preferred;
    const sameGroup = ([, , id, group]) => group === groups.get(preferred) && !used.has(id);
    return local.find(sameGroup)?.[2] || rows.find(sameGroup)?.[2]
        || local.find(([, , id]) => !used.has(id))?.[2] || SURVIVAL_ENEMY_PORTRAIT_IDS.find(id => !used.has(id));
}

export { survivalEnemyPortraitId as resolveSurvivalEnemyPortraitId };

export function resolveSurvivalEnemyPortrait(foe) {
    return SURVIVAL_ENEMY_PORTRAITS[survivalEnemyPortraitId(foe)];
}

// 仅供旧版纸娃娃配方接口使用，不参与战场外敌生成。
export function survivalEnemySpriteOptions(kit = WASTELAND_V3_MANIFEST) {
    const parts = id => kit.layers.find(l => l.id === id)?.parts || [];
    const rigs = [];
    for (const gender of ['masc', 'fem']) {
        const bases = filterPartsForGender(parts('base'), gender, 'base');
        for (const rig of new Set(bases.map(p => p.meta.rig))) {
            const ids = key => filterPartsForRig(filterPartsForGender(parts(key), gender, key), rig).map(p => p.id);
            rigs.push({ gender, base: ids('base'), outfit: ids('outfit'), hair: ids('hair') });
        }
    }
    return { rigs, hairColor: kit.palettes.hair.filter(c => !['#33445a', '#5b6355'].includes(c)) };
}

export function survivalEnemySpriteRecipe({ sprite, seed, slotIndex, usedBases = new Set(), kit = WASTELAND_V3_MANIFEST }) {
    const options = survivalEnemySpriteOptions(kit);
    const key = `raider:${seed}:${slotIndex}`;
    const pick = (list, field) => list.includes(sprite?.[field]) ? sprite[field] : list[hash32(`${key}|${field}`) % list.length];
    const requested = options.rigs.find(r => r.base.includes(sprite?.base));
    const gender = sprite?.gender === 'masc' || sprite?.gender === 'fem' ? sprite.gender : requested?.gender || pick(['masc', 'fem'], 'gender');
    const rigs = options.rigs.filter(r => r.gender === gender);
    const preferred = rigs.find(r => r === requested) || rigs.find(r => r.outfit.includes(sprite?.outfit) || r.hair.includes(sprite?.hair));
    const available = (preferred ? [preferred] : rigs).flatMap(r => r.base).filter(id => !usedBases.has(id));
    const base = pick(available, 'base');
    usedBases.add(base);
    const rig = rigs.find(r => r.base.includes(base));
    const hair = pick(rig.hair, 'hair');
    const hairBack = kit.layers.find(l => l.id === 'hair').parts.find(p => p.id === hair).meta.linkedPart?.hair_back;
    return {
        kitId: kit.kitId, kitVersion: kit.kitVersion, seed: key, gender,
        picks: { base, outfit: pick(rig.outfit, 'outfit'), hair, ...(hairBack ? { hair_back: hairBack } : {}) },
        palette: { hair: pick(options.hairColor, 'hairColor') },
    };
}
