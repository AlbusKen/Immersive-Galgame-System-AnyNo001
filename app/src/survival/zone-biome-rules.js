// 多地形专属设施准入与差异化产出规则库（纯函数、零外部依赖，杜绝循环引用）。
// 设计参考同行经典方案：
// - Frostpunk 内环避风枢纽（yard）
// - State of Decay 2 公路哨卡与电网地标（gate / substation）
// - Against the Storm + Endzone 肥土农牧与湿润河岸水脉（farm / river）
// - RimWorld 隘口高坡防线（wall）与 Surviving the Aftermath 工业废车拆解沟（scrapyard）

export function resolveBuildingSemanticKind(buildingId, category = 'facility') {
    const id = String(buildingId || '').toLowerCase();
    const cat = String(category || 'facility').toLowerCase();
    if (id.includes('hearth') || id.includes('fire') || id.includes('core') || cat === 'core') return 'hearth';
    if (id.includes('well') || id.includes('water') || id.includes('pump') || id.includes('purif')) return 'well';
    if (id.includes('garden') || id.includes('farm') || id.includes('crop') || id.includes('greenhouse')) return 'garden';
    if (id.includes('salvage') || id.includes('lumber') || id.includes('wood') || id.includes('shed') || id.includes('scrap')) return 'salvage';
    if (id.includes('med') || id.includes('clinic') || id.includes('infirmary') || id.includes('hospital') || cat === 'medical') return 'medical';
    if (id.includes('wall') || id.includes('fence') || id.includes('barricade') || cat === 'wall') return 'wall';
    if (id.includes('tower') || id.includes('turret') || id.includes('bunker') || id.includes('guard') || cat === 'defense') return 'watchtower';
    if (id.includes('tent') || id.includes('bunk') || id.includes('cabin') || id.includes('dorm') || cat === 'shelter') return 'tent';
    if (id.includes('workshop') || id.includes('craft') || id.includes('forge') || id.includes('bench') || id.includes('power') || id.includes('gen') || cat === 'facility') return 'workshop';
    if (cat === 'production') return 'salvage';
    return 'workshop';
}

const KIND_LABELS = Object.freeze({
    hearth: '核心火塘',
    tent: '居所帐篷',
    well: '取水设施',
    garden: '农耕菜圃',
    salvage: '拆解/采料棚',
    medical: '医务救护',
    wall: '防线围墙',
    watchtower: '警戒哨塔',
    workshop: '工坊/能源设施',
});

export const ZONE_BIOME_RULES = Object.freeze({
    yard: Object.freeze({
        biome: 'yard',
        label: '旧砖窑内院',
        tagline: '避风核心枢纽 · 全类基础生活设施',
        allowedKinds: Object.freeze(['hearth', 'tent', 'well', 'garden', 'salvage', 'medical', 'wall', 'watchtower', 'workshop']),
        resourceMults: Object.freeze({}),
        defenseMult: 1.0,
        healMult: 1.0,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['核心枢纽 · 全类起手设施', '基准产出 ×1.0']),
        allowHint: '避风内院可修建全部基础生活、医疗、水粮与初期工事；外扩专精地形可获更高专项产出。',
    }),
    gate: Object.freeze({
        biome: 'gate',
        label: '荒原公路口',
        tagline: '前哨哨卡与残骸公路 · 警戒与路边拆拾',
        allowedKinds: Object.freeze(['wall', 'watchtower', 'salvage', 'workshop', 'medical']),
        resourceMults: Object.freeze({ scrap: 1.25, wood: 1.1 }),
        defenseMult: 1.25,
        healMult: 1.0,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['防御 +25%', '废铁 +25%', '禁建农田/水井/帐篷']),
        allowHint: '硬质残破柏油路：适合哨塔、路障围墙、拆料整备与前沿急救；无法开垦菜圃或掘井。',
    }),
    farm: Object.freeze({
        biome: 'farm',
        label: '向阳农牧坡',
        tagline: '疏松向阳肥土 · 废土农牧口粮命脉',
        allowedKinds: Object.freeze(['garden', 'well', 'tent', 'medical']),
        resourceMults: Object.freeze({ food: 1.4, water: 1.1 }),
        defenseMult: 0.85,
        healMult: 1.1,
        moraleBonusPerBuilding: 1,
        traitBadges: Object.freeze(['口粮 +40%', '净水 +10%', '禁建重工事/工坊']),
        allowHint: '向阳缓坡沃土：极适合菜圃、水井与农牧棚舍，口粮大增产；土质松软不可修建围墙、哨塔或重工坊。',
    }),
    wall: Object.freeze({
        biome: 'wall',
        label: '高坡外墙防线',
        tagline: '制高堑壕土坡 · 正面铁壁防线',
        allowedKinds: Object.freeze(['wall', 'watchtower', 'workshop', 'medical']),
        resourceMults: Object.freeze({ scrap: 1.15, wood: 1.15 }),
        defenseMult: 1.4,
        healMult: 1.0,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['防御 +40%', '修械产出 +15%', '禁建农田/水井/帐篷']),
        allowHint: '高坡坚硬砾石地基：围墙与哨塔防御收益 +40%，适合配套修械工坊与战地急救；不适合耕种或居住。',
    }),
    scrapyard: Object.freeze({
        biome: 'scrapyard',
        label: '工业废车场',
        tagline: '钢架车骸拆解沟 · 废铁木材与零件圣地',
        allowedKinds: Object.freeze(['salvage', 'workshop', 'wall', 'watchtower']),
        resourceMults: Object.freeze({ scrap: 1.5, wood: 1.25, power: 1.2 }),
        defenseMult: 1.1,
        healMult: 0.9,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['废铁 +50%', '木材 +25%', '电力 +20%']),
        allowHint: '遍地报废卡车与钢梁：拆解棚与工坊产出暴涨；油污锈蚀严重，不可修建菜圃、帐篷或医务站。',
    }),
    river: Object.freeze({
        biome: 'river',
        label: '地下水脉河滩',
        tagline: '浅溪淤泥冲积滩 · 净水与湿润沃土核心',
        allowedKinds: Object.freeze(['well', 'garden', 'salvage']),
        resourceMults: Object.freeze({ water: 1.5, food: 1.25, wood: 1.1 }),
        defenseMult: 0.85,
        healMult: 1.0,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['净水 +50%', '口粮 +25%', '禁建重防/住棚']),
        allowHint: '贴近地下水脉与冲积肥泥：水井产出 +50%、菜圃 +25%；河滩低洼湿滑，不可架设围墙、哨塔或帐篷。',
    }),
    substation: Object.freeze({
        biome: 'substation',
        label: '废弃变电站基座',
        tagline: '高压钢筋混凝土台座 · 后期能源与重防核心',
        allowedKinds: Object.freeze(['workshop', 'salvage', 'watchtower', 'wall']),
        resourceMults: Object.freeze({ power: 1.6, scrap: 1.25 }),
        defenseMult: 1.25,
        healMult: 1.0,
        moraleBonusPerBuilding: 0,
        traitBadges: Object.freeze(['电力 +60%', '废铁 +25%', '防御 +25%']),
        allowHint: '坚固钢筋水泥配电地基：工坊/电力设施产出 +60%、工事防御 +25%；全硬质水泥面无法掘井或种菜。',
    }),
});

export function getZoneBiomeRule(biome = 'yard') {
    const key = String(biome || 'yard').trim().toLowerCase();
    return ZONE_BIOME_RULES[key] || ZONE_BIOME_RULES.yard;
}

export function isBuildingAllowedInBiome(biome = 'yard', bDef = null) {
    if (!bDef) return { ok: true, kind: 'workshop', rule: getZoneBiomeRule(biome) };
    const rule = getZoneBiomeRule(biome);
    const kind = resolveBuildingSemanticKind(bDef.id, bDef.category);
    if (rule.allowedKinds.includes(kind)) {
        return { ok: true, kind, rule };
    }
    const kindName = KIND_LABELS[kind] || bDef.name || kind;
    return {
        ok: false,
        reason: 'building-biome-disallowed',
        kind,
        rule,
        message: `「${rule.label}」地形不适合修建${kindName}（${rule.allowHint}）`,
    };
}

export function getBiomeResourceMultiplier(biome = 'yard', resId = '') {
    const rule = getZoneBiomeRule(biome);
    const key = String(resId || '').trim().toLowerCase();
    const normalized = key === 'meds' ? 'medicine' : key;
    const m = rule.resourceMults?.[key] ?? rule.resourceMults?.[normalized];
    return Number.isFinite(Number(m)) ? Number(m) : 1;
}

export function formatBiomeTraitSummary(biome = 'yard') {
    const rule = getZoneBiomeRule(biome);
    return `${rule.label} · ${(rule.traitBadges || []).join(' · ')}`;
}
