// 生存版 2.0 AI 可拼装元系统 — 30 个严格正交的机制原子 DSL（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 定义合法视觉外壳（15 种）、视觉挂件（28 种）、资源别名映射与 30 个五大类机制原子；
// - 每个原子自带边界钳位、正负极性与强度计分公式，供 blueprint-compiler.js 与日结评估器确定性消费。

export const VALID_VISUAL_SHELLS = Object.freeze([
    'hearth_core',
    'iron_container',
    'brick_house',
    'wood_shack',
    'glass_greenhouse',
    'bunker_hatch',
    'watch_tower',
    'open_plaza',
    'kiln_furnace',
    'canvas_tents',
    'garage_bay',
    'water_cistern',
    'radio_mast',
    'market_stall',
    'fort_bastion',
]);

export const VALID_VISUAL_SHELL_SET = new Set(VALID_VISUAL_SHELLS);

export const VALID_VISUAL_PROPS = Object.freeze([
    'neon_tubes',
    'rooftop_megaphone',
    'warm_doorlight',
    'chimney_pipe',
    'red_cross_flag',
    'vines_planter',
    'barrel_sign',
    'sandbag_turret',
    'solar_panels',
    'radar_dish',
    'mech_arm',
    'graffiti_board',
    'soundproof_pads',
    'string_lights',
    'steam_vent',
    'water_tank',
    'ammo_crates',
    'antenna_array',
    'stove_flue',
    'work_crane',
    'barbed_wire',
    'spotlight_rig',
    'music_speaker',
    'cloth_awning',
    'generator_box',
    'drying_rack',
    'fuel_drums',
    'medical_lamp',
]);

export const VALID_VISUAL_PROP_SET = new Set(VALID_VISUAL_PROPS);

export const CANONICAL_RESOURCES = Object.freeze([
    'food_raw',
    'water',
    'wood',
    'scrap',
    'fuel',
    'ration',
    'alloy',
    'component',
    'chemical',
    'medkit',
    'core_cell',
    'scrip',
]);

export const CANONICAL_RESOURCE_SET = new Set(CANONICAL_RESOURCES);

export const RESOURCE_ALIASES = Object.freeze({
    food: 'food_raw',
    food_raw: 'food_raw',
    grain: 'food_raw',
    crop: 'food_raw',
    口粮: 'food_raw',
    生粮: 'food_raw',
    粮食: 'food_raw',
    食物: 'food_raw',
    water: 'water',
    净水: 'water',
    饮水: 'water',
    水: 'water',
    wood: 'wood',
    timber: 'wood',
    木材: 'wood',
    木头: 'wood',
    scrap: 'scrap',
    metal: 'scrap',
    iron: 'scrap',
    废铁: 'scrap',
    金属: 'scrap',
    fuel: 'fuel',
    oil: 'fuel',
    ethanol: 'fuel',
    power: 'fuel',
    燃料: 'fuel',
    柴油: 'fuel',
    酒精: 'fuel',
    电力: 'fuel',
    ration: 'ration',
    meal: 'ration',
    热餐: 'ration',
    干粮: 'ration',
    加工粮: 'ration',
    alloy: 'alloy',
    steel: 'alloy',
    钢材: 'alloy',
    精炼钢: 'alloy',
    合金: 'alloy',
    component: 'component',
    components: 'component',
    parts: 'component',
    零件: 'component',
    精密零件: 'component',
    chemical: 'chemical',
    chem: 'chemical',
    化工: 'chemical',
    药剂: 'chemical',
    火药: 'chemical',
    medicine: 'medkit',
    meds: 'medkit',
    medkit: 'medkit',
    药品: 'medkit',
    急救包: 'medkit',
    医疗品: 'medkit',
    core_cell: 'core_cell',
    core: 'core_cell',
    能源核: 'core_cell',
    scrip: 'scrip',
    currency: 'scrip',
    信用券: 'scrip',
});

export const RESOURCE_LABELS = Object.freeze({
    food_raw: '生粮',
    water: '净水',
    wood: '木材',
    scrap: '废铁',
    fuel: '燃料',
    ration: '热餐',
    alloy: '钢材',
    component: '精密零件',
    chemical: '化工药剂',
    medkit: '急救包',
    core_cell: '能源核',
    scrip: '信用券',
});

export const RESOURCE_TIER_MULTIPLIER = Object.freeze({
    food_raw: 1.0,
    water: 1.0,
    wood: 0.9,
    scrap: 1.05,
    fuel: 1.2,
    ration: 1.55,
    alloy: 1.75,
    component: 1.95,
    chemical: 1.8,
    medkit: 2.1,
    core_cell: 3.2,
    scrip: 1.6,
});

export const VALID_NEEDS = Object.freeze(['recreation', 'comfort', 'privacy', 'medical', 'food_quality']);
export const NEED_LABELS = Object.freeze({
    recreation: '精神娱乐',
    comfort: '劳逸平衡',
    privacy: '居住隐私',
    medical: '医疗安全',
    food_quality: '温饱品质',
});

export const VALID_SKILLS = Object.freeze(['construction', 'mechanical', 'farming', 'medical', 'scouting', 'combat']);
export const SKILL_LABELS = Object.freeze({
    construction: '土木',
    mechanical: '机械',
    farming: '农牧',
    medical: '医疗',
    scouting: '侦察',
    combat: '作战',
});

export const VALID_BIOMES = Object.freeze(['yard', 'farm', 'scrapyard', 'substation', 'river', 'gate', 'wall']);
export const BIOME_LABELS = Object.freeze({
    yard: '旧砖窑主院',
    farm: '东侧农牧坡',
    scrapyard: '北侧废车场',
    substation: '旧变电站',
    river: '河岸净水区',
    gate: '南侧贸易闸口',
    wall: '外围防线区',
});

export const VALID_COMBAT_STATS = Object.freeze(['atk', 'def', 'shield', 'crit']);
export const COMBAT_STAT_LABELS = Object.freeze({
    atk: '攻击',
    def: '防御',
    shield: '护盾',
    crit: '暴击',
});

export function normalizeResourceId(raw, fallback = 'scrap') {
    const key = String(raw ?? '').trim().toLowerCase();
    if (!key) return fallback;
    if (Object.prototype.hasOwnProperty.call(RESOURCE_ALIASES, key)) {
        return RESOURCE_ALIASES[key];
    }
    const rawTrim = String(raw ?? '').trim();
    if (Object.prototype.hasOwnProperty.call(RESOURCE_ALIASES, rawTrim)) {
        return RESOURCE_ALIASES[rawTrim];
    }
    return fallback;
}

// 将 v2 资源映射为 v1 兼容键（供旧版 camp-engine.js 建筑适配器回退使用）
export function toV1CompatibleResourceId(resId) {
    const norm = normalizeResourceId(resId, 'scrap');
    if (norm === 'food_raw' || norm === 'ration') return 'food';
    if (norm === 'medkit' || norm === 'chemical') return 'medicine';
    if (norm === 'fuel' || norm === 'core_cell') return 'power';
    if (norm === 'alloy' || norm === 'component' || norm === 'scrip') return 'scrap';
    return norm;
}

function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function clampInt(val, min, max, fallback) {
    return Math.round(clampNum(val, min, max, fallback));
}

function cleanShortText(text, maxLen = 40) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function resourceLabel(resId) {
    return RESOURCE_LABELS[resId] || resId;
}

// 30 个严格正交的机制原子（经济产线 5 + 电网环境 6 + 人类社会 7 + 战备防御 6 + 真实制约 6 = 30）
export const GENERATIVE_ATOMS = Object.freeze([
    // ==================== 一、经济产线（5） ====================
    Object.freeze({
        id: 'produce_daily',
        category: 'economy',
        polarity: 'benefit',
        scorePerUnit: 3.0,
        min: 1,
        max: 12,
        defaultValue: 3,
        resourceScope: 'any',
        label: '每日产出',
        describe(val) {
            const res = normalizeResourceId(val?.resource, 'scrap');
            const amt = clampInt(val?.amount ?? val, 1, 12, 3);
            return `每日产出 ${resourceLabel(res)} +${amt}`;
        },
    }),
    Object.freeze({
        id: 'recipe_convert',
        category: 'economy',
        polarity: 'benefit',
        scorePerUnit: 2.6,
        min: 1,
        max: 8,
        defaultValue: 2,
        resourceScope: 'industrial',
        label: '原料转化配方',
        describe(val) {
            const inRes = normalizeResourceId(val?.inputResource, 'food_raw');
            const outRes = normalizeResourceId(val?.outputResource, 'ration');
            const inAmt = clampInt(val?.inputAmount, 1, 12, 2);
            const outAmt = clampInt(val?.outputAmount ?? val, 1, 8, 2);
            return `每日消耗 ${resourceLabel(inRes)} ${inAmt} → 转化 ${resourceLabel(outRes)} ${outAmt}`;
        },
    }),
    Object.freeze({
        id: 'storage_cap',
        category: 'economy',
        polarity: 'benefit',
        scorePerUnit: 0.4,
        min: 10,
        max: 120,
        defaultValue: 30,
        resourceScope: 'storage',
        label: '仓储扩容',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 10, 120, 30);
            return `营地仓储上限 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'upkeep_reduce',
        category: 'economy',
        polarity: 'benefit',
        scorePerUnit: 0.65,
        min: 5,
        max: 35,
        defaultValue: 12,
        resourceScope: 'maintenance',
        label: '维护节能',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 35, 12);
            return `设施日常维护与损耗降低 ${pct}%`;
        },
    }),
    Object.freeze({
        id: 'craft_speed_bonus',
        category: 'economy',
        polarity: 'benefit',
        scorePerUnit: 0.55,
        min: 5,
        max: 40,
        defaultValue: 15,
        resourceScope: 'workshop',
        label: '制造提速',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 40, 15);
            return `工坊加工与建造效率提升 ${pct}%`;
        },
    }),

    // ==================== 二、电网环境（6） ====================
    Object.freeze({
        id: 'power_gen',
        category: 'grid_env',
        polarity: 'benefit',
        scorePerUnit: 2.2,
        min: 2,
        max: 25,
        defaultValue: 6,
        resourceScope: 'power',
        label: '实时发电',
        describe(val) {
            const kw = clampInt(val?.amount ?? val, 2, 25, 6);
            return `电网输出 +${kw} kW`;
        },
    }),
    Object.freeze({
        id: 'power_draw',
        category: 'grid_env',
        polarity: 'drawback',
        scorePerUnit: 1.7,
        min: 1,
        max: 20,
        defaultValue: 4,
        resourceScope: 'power',
        label: '持续耗电',
        describe(val) {
            const kw = clampInt(val?.amount ?? val, 1, 20, 4);
            return `持续占用电网负载 ${kw} kW`;
        },
    }),
    Object.freeze({
        id: 'heat_aura',
        category: 'grid_env',
        polarity: 'benefit',
        scorePerUnit: 1.35,
        min: 2,
        max: 20,
        defaultValue: 6,
        resourceScope: 'thermal',
        label: '供暖辐射',
        describe(val) {
            const deg = clampInt(val?.amount ?? val, 2, 20, 6);
            return `所在分区供暖值 +${deg}`;
        },
    }),
    Object.freeze({
        id: 'insulation',
        category: 'grid_env',
        polarity: 'benefit',
        scorePerUnit: 0.5,
        min: 5,
        max: 40,
        defaultValue: 15,
        resourceScope: 'thermal',
        label: '隔热保温',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 40, 15);
            return `隔热与抗寒防风能力 +${pct}%`;
        },
    }),
    Object.freeze({
        id: 'noise_delta',
        category: 'grid_env',
        polarity: 'drawback',
        scorePerUnit: 0.9,
        min: -20,
        max: 25,
        defaultValue: 6,
        resourceScope: 'noise',
        label: '噪音变动',
        describe(val) {
            const n = clampInt(val?.amount ?? val, -20, 25, 6);
            return n < 0 ? `隔音降噪 ${n}（降低威胁吸引）` : `产生营地噪音 +${n}（提高外界侦察风险）`;
        },
    }),
    Object.freeze({
        id: 'pollution_delta',
        category: 'grid_env',
        polarity: 'drawback',
        scorePerUnit: 0.85,
        min: -15,
        max: 20,
        defaultValue: 5,
        resourceScope: 'environment',
        label: '污染变动',
        describe(val) {
            const p = clampInt(val?.amount ?? val, -15, 20, 5);
            return p < 0 ? `环境净化 ${p}` : `产生废气/废渣污染 +${p}`;
        },
    }),

    // ==================== 三、人类社会（7） ====================
    Object.freeze({
        id: 'morale_daily',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 2.4,
        min: 1,
        max: 12,
        defaultValue: 3,
        resourceScope: 'social',
        label: '每日士气',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 1, 12, 3);
            return `全营地每日士气 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'stamina_rec',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 1.0,
        min: 2,
        max: 20,
        defaultValue: 6,
        resourceScope: 'social',
        label: '体力恢复',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 2, 20, 6);
            return `成员每日额外恢复体力 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'energy_rec',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 1.0,
        min: 2,
        max: 20,
        defaultValue: 6,
        resourceScope: 'social',
        label: '精力恢复',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 2, 20, 6);
            return `成员每日额外恢复精力 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'need_satisfy',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 1.9,
        min: 1,
        max: 10,
        defaultValue: 4,
        resourceScope: 'social',
        label: '心智需求满足',
        describe(val) {
            const need = VALID_NEEDS.includes(val?.need) ? val.need : 'recreation';
            const amt = clampInt(val?.amount ?? val, 1, 10, 4);
            return `满足「${NEED_LABELS[need]}」需求 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'bond_rate',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 0.45,
        min: 5,
        max: 40,
        defaultValue: 15,
        resourceScope: 'social',
        label: '羁绊升温',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 40, 15);
            return `同伴互动好感与默契成长 +${pct}%`;
        },
    }),
    Object.freeze({
        id: 'trauma_heal',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 2.2,
        min: 1,
        max: 10,
        defaultValue: 3,
        resourceScope: 'medical',
        label: '心理创伤抚平',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 1, 10, 3);
            return `每日安抚心理创伤/恐慌进度 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'skill_xp_rate',
        category: 'social',
        polarity: 'benefit',
        scorePerUnit: 0.45,
        min: 5,
        max: 40,
        defaultValue: 15,
        resourceScope: 'social',
        label: '工种历练加速',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 40, 15);
            return `成员工种熟练度获取速度 +${pct}%`;
        },
    }),

    // ==================== 四、战备防御（6） ====================
    Object.freeze({
        id: 'camp_defense',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 1.1,
        min: 2,
        max: 35,
        defaultValue: 8,
        resourceScope: 'defense',
        label: '营地防线',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 2, 35, 8);
            return `营地综合防御值 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'intel_clue_rate',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 0.55,
        min: 5,
        max: 40,
        defaultValue: 15,
        resourceScope: 'intel',
        label: '情报预警',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 5, 40, 15);
            return `外围威胁侦测与情报线索获取 +${pct}%`;
        },
    }),
    Object.freeze({
        id: 'raid_delay',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 4.5,
        min: 1,
        max: 5,
        defaultValue: 1,
        resourceScope: 'defense',
        label: '袭营迟滞',
        describe(val) {
            const days = clampInt(val?.amount ?? val, 1, 5, 1);
            return `迟滞敌对势力进攻准备期 +${days} 天`;
        },
    }),
    Object.freeze({
        id: 'turret_salvo',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 3.8,
        min: 1,
        max: 8,
        defaultValue: 2,
        resourceScope: 'defense',
        label: '炮台齐射支援',
        describe(val) {
            const dmg = clampInt(val?.amount ?? val, 1, 8, 2);
            return `基地保卫战每回合自动火力支援 ${dmg} 点伤害`;
        },
    }),
    Object.freeze({
        id: 'battle_card_inject',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 6.0,
        min: 1,
        max: 3,
        defaultValue: 1,
        resourceScope: 'combat',
        label: '注入战术卡',
        describe(val) {
            const copies = clampInt(val?.copies ?? val?.amount ?? val, 1, 3, 1);
            const cardName = cleanShortText(val?.cardName || '自制战术牌', 20);
            return `战斗卡组注入 ${copies} 张「${cardName}」`;
        },
    }),
    Object.freeze({
        id: 'combat_stat_buff',
        category: 'defense',
        polarity: 'benefit',
        scorePerUnit: 3.4,
        min: 1,
        max: 5,
        defaultValue: 2,
        resourceScope: 'combat',
        label: '作战属性增益',
        describe(val) {
            const stat = VALID_COMBAT_STATS.includes(val?.stat) ? val.stat : 'atk';
            const amt = clampInt(val?.amount ?? val, 1, 5, 2);
            return `作战单位「${COMBAT_STAT_LABELS[stat]}」+${amt}`;
        },
    }),

    // ==================== 五、真实制约（6） ====================
    Object.freeze({
        id: 'upkeep_daily',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 2.3,
        min: 1,
        max: 8,
        defaultValue: 2,
        resourceScope: 'any',
        label: '每日消耗',
        describe(val) {
            const res = normalizeResourceId(val?.resource, 'scrap');
            const amt = clampInt(val?.amount ?? val, 1, 8, 2);
            return `每日维护消耗 ${resourceLabel(res)} -${amt}`;
        },
    }),
    Object.freeze({
        id: 'unpowered_penalty',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 0.08,
        min: 25,
        max: 100,
        defaultValue: 100,
        resourceScope: 'power',
        label: '断电停摆',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 25, 100, 100);
            return pct >= 100 ? '断电时完全停机失效' : `断电时效能骤降 ${pct}%`;
        },
    }),
    Object.freeze({
        id: 'attract_threat',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 2.1,
        min: 1,
        max: 12,
        defaultValue: 3,
        resourceScope: 'defense',
        label: '招引威胁',
        describe(val) {
            const amt = clampInt(val?.amount ?? val, 1, 12, 3);
            return `每日额外累积外界威胁度 +${amt}`;
        },
    }),
    Object.freeze({
        id: 'require_skill',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 2.4,
        min: 1,
        max: 5,
        defaultValue: 2,
        resourceScope: 'social',
        label: '技师门槛',
        describe(val) {
            const skill = VALID_SKILLS.includes(val?.skill) ? val.skill : 'mechanical';
            const lv = clampInt(val?.level ?? val?.amount ?? val, 1, 5, 2);
            return `需「${SKILL_LABELS[skill]}」Lv.${lv} 以上成员值守`;
        },
    }),
    Object.freeze({
        id: 'biome_lock',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 3.0,
        min: 1,
        max: 3,
        defaultValue: 1,
        resourceScope: 'zone',
        label: '分区地形限定',
        describe(val) {
            const list = Array.isArray(val?.biomes)
                ? val.biomes.filter((b) => VALID_BIOMES.includes(b))
                : (VALID_BIOMES.includes(val?.biome) ? [val.biome] : ['scrapyard']);
            const names = (list.length ? list : ['scrapyard']).map((b) => BIOME_LABELS[b] || b).join(' / ');
            return `仅限建于：${names}`;
        },
    }),
    Object.freeze({
        id: 'work_hazard_chance',
        category: 'constraint',
        polarity: 'drawback',
        scorePerUnit: 0.45,
        min: 2,
        max: 25,
        defaultValue: 6,
        resourceScope: 'medical',
        label: '工伤风险',
        describe(val) {
            const pct = clampInt(val?.amount ?? val, 2, 25, 6);
            return `每日值守存在 ${pct}% 轻伤或过劳风险`;
        },
    }),
]);

export const ATOM_MAP = Object.freeze(
    Object.fromEntries(GENERATIVE_ATOMS.map((atom) => [atom.id, atom])),
);

export function getAtomDef(atomId) {
    const key = String(atomId || '').trim();
    return Object.prototype.hasOwnProperty.call(ATOM_MAP, key) ? ATOM_MAP[key] : null;
}

// 白名单规范化与边界钳位单个原子配置（静默剔除非法字段，返回规范纯 JSON 结构）
export function sanitizeAtomEntry(raw) {
    if (!raw || typeof raw !== 'object') {
        return { atom: null, clamped: false, warnings: ['invalid_atom_object'] };
    }
    const atomId = String(raw.id || raw.atom || raw.type || '').trim();
    const def = getAtomDef(atomId);
    if (!def) {
        return { atom: null, clamped: false, warnings: [`unknown_atom:${atomId || 'empty'}`] };
    }

    const warnings = [];
    let clamped = false;
    const checkClamp = (rawNum, finalNum, fieldName) => {
        const parsed = Number(rawNum);
        if (Number.isFinite(parsed) && Math.abs(parsed - finalNum) > 1e-6) {
            clamped = true;
            warnings.push(`clamped:${atomId}.${fieldName}:${parsed}->${finalNum}`);
        }
    };

    if (atomId === 'produce_daily' || atomId === 'upkeep_daily') {
        const resource = normalizeResourceId(raw.resource ?? raw.target ?? raw.res, 'scrap');
        const rawAmt = raw.amount ?? raw.value ?? def.defaultValue;
        const amount = clampInt(rawAmt, def.min, def.max, def.defaultValue);
        checkClamp(rawAmt, amount, 'amount');
        const atom = { id: atomId, resource, amount };
        return { atom, clamped, warnings };
    }

    if (atomId === 'recipe_convert') {
        const inputResource = normalizeResourceId(raw.inputResource ?? raw.input ?? raw.from, 'food_raw');
        let outputResource = normalizeResourceId(raw.outputResource ?? raw.output ?? raw.to, 'ration');
        if (outputResource === inputResource) {
            outputResource = inputResource === 'food_raw' ? 'ration' : 'component';
            warnings.push(`adjusted_same_recipe_resource:${inputResource}->${outputResource}`);
        }
        const rawIn = raw.inputAmount ?? raw.inAmount ?? 2;
        const inputAmount = clampInt(rawIn, 1, 12, 2);
        checkClamp(rawIn, inputAmount, 'inputAmount');
        const rawOut = raw.outputAmount ?? raw.outAmount ?? raw.amount ?? raw.value ?? def.defaultValue;
        const outputAmount = clampInt(rawOut, def.min, def.max, def.defaultValue);
        checkClamp(rawOut, outputAmount, 'outputAmount');
        const atom = { id: atomId, inputResource, inputAmount, outputResource, outputAmount };
        return { atom, clamped, warnings };
    }

    if (atomId === 'need_satisfy') {
        const rawNeed = String(raw.need ?? raw.target ?? 'recreation').trim().toLowerCase();
        const need = VALID_NEEDS.includes(rawNeed) ? rawNeed : 'recreation';
        const rawAmt = raw.amount ?? raw.value ?? def.defaultValue;
        const amount = clampInt(rawAmt, def.min, def.max, def.defaultValue);
        checkClamp(rawAmt, amount, 'amount');
        return { atom: { id: atomId, need, amount }, clamped, warnings };
    }

    if (atomId === 'battle_card_inject') {
        const rawCopies = raw.copies ?? raw.amount ?? raw.value ?? def.defaultValue;
        const copies = clampInt(rawCopies, def.min, def.max, def.defaultValue);
        checkClamp(rawCopies, copies, 'copies');
        const cardName = cleanShortText(raw.cardName || raw.name || '废土自制战术牌', 20) || '废土自制战术牌';
        const cardId = cleanShortText(raw.cardId || '', 32).replace(/[^a-zA-Z0-9_-]/g, '') || '';
        const effectText = cleanShortText(raw.effectText || raw.desc || '战场临时压制与机动支援', 60);
        return {
            atom: {
                id: atomId,
                copies,
                cardName,
                ...(cardId ? { cardId } : {}),
                effectText,
            },
            clamped,
            warnings,
        };
    }

    if (atomId === 'combat_stat_buff') {
        const rawStat = String(raw.stat ?? raw.target ?? 'atk').trim().toLowerCase();
        const stat = VALID_COMBAT_STATS.includes(rawStat) ? rawStat : 'atk';
        const rawAmt = raw.amount ?? raw.value ?? def.defaultValue;
        const amount = clampInt(rawAmt, def.min, def.max, def.defaultValue);
        checkClamp(rawAmt, amount, 'amount');
        return { atom: { id: atomId, stat, amount }, clamped, warnings };
    }

    if (atomId === 'require_skill') {
        const rawSkill = String(raw.skill ?? raw.target ?? 'mechanical').trim().toLowerCase();
        const skill = VALID_SKILLS.includes(rawSkill) ? rawSkill : 'mechanical';
        const rawLv = raw.level ?? raw.amount ?? raw.value ?? def.defaultValue;
        const level = clampInt(rawLv, def.min, def.max, def.defaultValue);
        checkClamp(rawLv, level, 'level');
        return { atom: { id: atomId, skill, level }, clamped, warnings };
    }

    if (atomId === 'biome_lock') {
        const rawBiomes = Array.isArray(raw.biomes)
            ? raw.biomes
            : (raw.biome ? [raw.biome] : ['scrapyard']);
        const biomes = Array.from(
            new Set(rawBiomes.map((b) => String(b || '').trim().toLowerCase()).filter((b) => VALID_BIOMES.includes(b))),
        ).slice(0, 3);
        const finalBiomes = biomes.length ? biomes : ['scrapyard'];
        return { atom: { id: atomId, biomes: finalBiomes }, clamped, warnings };
    }

    const rawVal = raw.amount ?? raw.value ?? def.defaultValue;
    let amount = clampInt(rawVal, def.min, def.max, def.defaultValue);
    if ((atomId === 'noise_delta' || atomId === 'pollution_delta') && amount === 0) {
        amount = def.defaultValue;
    }
    checkClamp(rawVal, amount, 'amount');
    return { atom: { id: atomId, amount }, clamped, warnings };
}

// 确定性计算单个规范化原子的极性与强度分（严格正交；支持 noise_delta/pollution_delta 负值作为降噪/净化收益）
export function computeAtomScore(atom) {
    const def = getAtomDef(atom?.id);
    if (!def) return { polarity: 'benefit', score: 0 };

    if (atom.id === 'produce_daily') {
        const mult = RESOURCE_TIER_MULTIPLIER[atom.resource] ?? 1.0;
        return { polarity: 'benefit', score: Number((atom.amount * def.scorePerUnit * mult).toFixed(2)) };
    }

    if (atom.id === 'upkeep_daily') {
        const mult = RESOURCE_TIER_MULTIPLIER[atom.resource] ?? 1.0;
        return { polarity: 'drawback', score: Number((atom.amount * def.scorePerUnit * mult).toFixed(2)) };
    }

    if (atom.id === 'recipe_convert') {
        const inMult = RESOURCE_TIER_MULTIPLIER[atom.inputResource] ?? 1.0;
        const outMult = RESOURCE_TIER_MULTIPLIER[atom.outputResource] ?? 1.2;
        const netValueGain = Math.max(
            0.8,
            atom.outputAmount * outMult - atom.inputAmount * inMult * 0.45,
        );
        return { polarity: 'benefit', score: Number((netValueGain * def.scorePerUnit).toFixed(2)) };
    }

    if (atom.id === 'noise_delta' || atom.id === 'pollution_delta') {
        const amt = Number(atom.amount) || 0;
        if (amt < 0) {
            return { polarity: 'benefit', score: Number((Math.abs(amt) * def.scorePerUnit * 1.15).toFixed(2)) };
        }
        return { polarity: 'drawback', score: Number((amt * def.scorePerUnit).toFixed(2)) };
    }

    if (atom.id === 'battle_card_inject') {
        return { polarity: 'benefit', score: Number(((atom.copies || 1) * def.scorePerUnit).toFixed(2)) };
    }

    if (atom.id === 'require_skill') {
        return { polarity: 'drawback', score: Number(((atom.level || 1) * def.scorePerUnit).toFixed(2)) };
    }

    if (atom.id === 'biome_lock') {
        const count = Array.isArray(atom.biomes) ? atom.biomes.length : 1;
        // 可选分区越少制约越强：1 个分区 = 满额 1.5x，2 个 = 1.0x，3 个 = 0.6x
        const restrictFactor = count <= 1 ? 1.5 : (count === 2 ? 1.0 : 0.6);
        return { polarity: 'drawback', score: Number((def.scorePerUnit * restrictFactor).toFixed(2)) };
    }

    const units = Math.abs(Number(atom.amount) || 0);
    return {
        polarity: def.polarity,
        score: Number((units * def.scorePerUnit).toFixed(2)),
    };
}

export function describeAtomEntry(atom) {
    const def = getAtomDef(atom?.id);
    if (!def) return '';
    return def.describe(atom);
}
