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
});
export const SURVIVAL_ENEMY_PORTRAIT_IDS = Object.freeze(Object.keys(SURVIVAL_ENEMY_PORTRAITS));

// 每环先抽当地常见种，再由同环其余兵种补齐；同一队不重复抽取。
const RINGS = {
    1: [
        ['灰狗摸哨', /forest|ambush|林|伏击/],
        ['流窜土枪手', /urban|industrial|城|厂/],
        ['铁锈侦察摩托手', /highway|industrial|公路|工业/],
        ['畸变荒原腐狼', /forest|highway|林|荒野|公路/, 'enemy-feral-hound'],
        ['游荡辐射腐尸', /clinic|bunker|urban|医院|废墟|地堡/, 'enemy-acid-ghoul'],
        ['黑市伏击手', /urban|ambush|黑市|伏击/],
    ],
    2: [
        ['铁锈重甲打手', /industrial|urban|工业|城/, 'enemy-raider-bruiser'],
        ['荒原狙击哨', /highway|ambush|forest|公路|伏击|林/, 'enemy-raider-sniper'],
        ['废土纵火爆破手', /industrial|highway|工业|公路/, 'enemy-raider-pyro'],
        ['铁锈帮头目', /industrial|ambush|工业|伏击/, 'enemy-raider-boss'],
        ['铁轨公社武装护卫', /rail|metro|urban|地铁|轨道/],
        ['废墟甲壳变异虫', /sewer|pipe|underground|forest|管网|地下|林/, 'enemy-mutant-crawler'],
        ['辐射酸液巨尸', /clinic|sewer|pipe|underground|医院|管网|地下/, 'enemy-acid-ghoul'],
        ['暴走旧世警备机兵', /industrial|bunker|rail|工业|地堡|轨道/, 'enemy-rogue-drone'],
    ],
    3: [
        ['零号局防化收容兵', /clinic|lab|bunker|医院|实验室|地堡/, 'enemy-hazmat-cleaner'],
        ['失控外骨骼处刑卫', /industrial|bunker|urban|工业|地堡|城/, 'enemy-exo-enforcer'],
        ['禁区盲眼声呐猎手', /metro|underground|ambush|forest|地铁|地下|林/, 'enemy-blind-stalker'],
        ['旧世地下实验体', /lab|clinic|underground|实验室|医院|地下/, 'enemy-lab-aberration'],
        ['灰烬磁暴异常体', /ash|storm|highway|灰烬|磁暴|公路/, 'enemy-ash-anomaly'],
        ['管网孢雾母巢巨兽', /sewer|pipe|metro|forest|管网|地铁|林/, 'enemy-brood-behemoth'],
    ],
};
const catalog = new Map(Object.values(RINGS).flat().map(([name, , id]) => [name, id]));
export const isSurvivalEnemyName = name => catalog.has(name);

export function survivalEnemyRoster({ ring, biome = '', seed }) {
    const rows = RINGS[ring];
    const place = String(biome).toLowerCase();
    const score = ([name, habitat]) => (habitat.test(place) ? 0 : 2 ** 32) + hash32(`${seed}|${place}|${name}`);
    return [...rows].sort((a, b) => score(a) - score(b)).map(([name]) => name);
}

const ALIASES = [
    [/母巢|孢雾|巨兽/, 'enemy-brood-behemoth'], [/盲眼|声呐/, 'enemy-blind-stalker'],
    [/实验体|实验怪/, 'enemy-lab-aberration'], [/磁暴|异常体/, 'enemy-ash-anomaly'],
    [/外骨骼|处刑卫/, 'enemy-exo-enforcer'], [/防化|收容兵/, 'enemy-hazmat-cleaner'],
    [/机兵|无人机|警备机|机器人/, 'enemy-rogue-drone'], [/甲壳|虫|蜘蛛/, 'enemy-mutant-crawler'],
    [/尸|感染者/, 'enemy-acid-ghoul'], [/腐狼|野狼|巨犬|猎犬|潜伏犬|畸变犬/, 'enemy-feral-hound'],
    [/狙击|神枪手/, 'enemy-raider-sniper'], [/纵火|爆破/, 'enemy-raider-pyro'],
    [/重甲|重装打手/, 'enemy-raider-bruiser'], [/头目|帮主|匪首/, 'enemy-raider-boss'],
];
const TYPE_IDS = new Map([['beast', 'enemy-feral-hound'], ['undead', 'enemy-acid-ghoul'],
    ['golem', 'enemy-rogue-drone'], ['swarm', 'enemy-mutant-crawler'], ['giant', 'enemy-brood-behemoth']]);

export function survivalEnemyPortraitId({ name, portraitId, art, type, artMode } = {}) {
    if (SURVIVAL_ENEMY_PORTRAIT_IDS.includes(portraitId)) return portraitId;
    const matched = catalog.get(name) || ALIASES.find(([re]) => re.test(name))?.[1] || TYPE_IDS.get(type || art);
    return matched || (artMode === 'portrait' ? 'enemy-raider-bruiser' : '');
}

export function resolveSurvivalEnemyPortrait(foe) {
    return SURVIVAL_ENEMY_PORTRAITS[survivalEnemyPortraitId(foe)] || '';
}

// 按骨架分组传给模型，校验也只用同一组。内置清单在包内，不读取磁盘。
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
