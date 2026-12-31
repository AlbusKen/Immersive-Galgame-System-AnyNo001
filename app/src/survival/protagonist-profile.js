// 主角自动建档纯函数引擎（单源事实：供 replay.js 与 protagonist-creator.js 共用）
// 严禁导入 visual / host / core；输出确定性、可序列化，零副作用。

const ABILITY_KEYS = Object.freeze(['str', 'dex', 'con', 'int', 'wis', 'cha']);

function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanText(val, maxLen = 120) {
    return String(val ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cloneSpecialty(spec) {
    return {
        id: String(spec.id || '').trim(),
        name: String(spec.name || '').trim(),
        category: String(spec.category || 'survival').trim(),
        desc: String(spec.desc || '').trim(),
        tags: Array.isArray(spec.tags) ? spec.tags.map((t) => String(t || '').trim()).filter(Boolean) : [],
        bonusLabel: String(spec.bonusLabel || '').trim(),
    };
}

export const PROTAGONIST_OCCUPATION_PROFILES = Object.freeze({
    退役工兵: Object.freeze({
        occupation: '退役工兵',
        abilities: Object.freeze({ str: 14, dex: 11, con: 14, int: 12, wis: 11, cha: 10 }),
        starterResources: Object.freeze({ scrap: 4 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_field_repair',
                name: '工程抢修',
                category: 'engineering',
                desc: '熟悉工事搭建与机械检修，显著提升设施建造与应急抢修效率。',
                tags: Object.freeze(['build', 'repair', 'engineering']),
                bonusLabel: '设施建造/抢修 +20%',
            }),
            Object.freeze({
                id: 'spec_fortification',
                name: '掩体构筑',
                category: 'defense',
                desc: '精通防线加固与路障布置，值守据点防线时更稳固可靠。',
                tags: Object.freeze(['defense', 'wall', 'combat']),
                bonusLabel: '防线构筑 +15%',
            }),
            Object.freeze({
                id: 'spec_scrap_salvage',
                name: '拆解回收',
                category: 'scavenge',
                desc: '擅长拆解旧世机械与钢架，外出搜刮废铁与金属构件收获更丰。',
                tags: Object.freeze(['scavenge', 'scrap', 'salvage']),
                bonusLabel: '废铁拆解 +20%',
            }),
        ]),
        skills: Object.freeze(['掩体构筑', '机械抢修', '近战突围', '爆破拆解']),
        traits: Object.freeze(['沉稳老兵', '铁手巧匠']),
        profileSummary: '前工程兵骨干，筋骨硬朗且精通筑防与机械抢修，是据点基建与突围的中流砥柱。',
    }),
    战地医护: Object.freeze({
        occupation: '战地医护',
        abilities: Object.freeze({ str: 10, dex: 11, con: 11, int: 14, wis: 14, cha: 12 }),
        starterResources: Object.freeze({ medicine: 2 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_combat_triage',
                name: '战地急救',
                category: 'medical',
                desc: '精通创伤清创与战时止血，大幅提高急救回血与医疗设施产出。',
                tags: Object.freeze(['medical', 'heal', 'triage']),
                bonusLabel: '急救回血/医疗产出 +25%',
            }),
            Object.freeze({
                id: 'spec_field_chemistry',
                name: '药剂调配',
                category: 'craft',
                desc: '善于利用草药与消毒原料配制应急敷料，提高医疗物资转化率。',
                tags: Object.freeze(['medicine', 'craft', 'chemistry']),
                bonusLabel: '药品调制效率 +20%',
            }),
            Object.freeze({
                id: 'spec_wasteland_empathy',
                name: '废土交涉',
                category: 'social',
                desc: '医者仁心易获流浪者信任，招募说服与安抚营地人心更具优势。',
                tags: Object.freeze(['social', 'recruit', 'cha']),
                bonusLabel: '魅力/口才招募检定 +2',
            }),
        ]),
        skills: Object.freeze(['战地清创', '应急配药', '危情安抚', '伤情研判']),
        traits: Object.freeze(['冷静诊手', '仁心医者']),
        profileSummary: '经验丰富的战地医护，擅长急救清创与药剂调配，能稳住伤员与营地士气。',
    }),
    荒原斥候: Object.freeze({
        occupation: '荒原斥候',
        abilities: Object.freeze({ str: 11, dex: 14, con: 11, int: 11, wis: 13, cha: 12 }),
        starterResources: Object.freeze({ food: 4 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_wasteland_recon',
                name: '荒原侦察',
                category: 'exploration',
                desc: '熟悉废墟暗巷与求救信号追踪，外出探索更容易发现幸存者与新区域线索。',
                tags: Object.freeze(['exploration', 'recon', 'survivor']),
                bonusLabel: '探索遇人/线索发现 +20%',
            }),
            Object.freeze({
                id: 'spec_stealth_scavenge',
                name: '潜行摸哨',
                category: 'stealth',
                desc: '惯于规避危险游荡群，遭遇伏击时突围与避险检定显著占优。',
                tags: Object.freeze(['stealth', 'breakout', 'dex']),
                bonusLabel: '突围/避险检定 +2',
            }),
            Object.freeze({
                id: 'spec_wasteland_negotiation',
                name: '废土交涉',
                category: 'social',
                desc: '常与荒原散客与行商打交道，擅长以暗号与情报打动陌生幸存者。',
                tags: Object.freeze(['social', 'recruit', 'cha']),
                bonusLabel: '魅力/口才招募检定 +2',
            }),
        ]),
        skills: Object.freeze(['迹线追踪', '潜行避险', '远距侦察', '荒原联络']),
        traits: Object.freeze(['敏锐直觉', '独行老手']),
        profileSummary: '久经废土的荒原斥候，步履敏捷且眼界独到，擅长寻址开图、遇人联络与险境脱身。',
    }),
    拾荒木工: Object.freeze({
        occupation: '拾荒木工',
        abilities: Object.freeze({ str: 13, dex: 11, con: 13, int: 11, wis: 13, cha: 11 }),
        starterResources: Object.freeze({ wood: 6 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_timber_craft',
                name: '木作搭建',
                category: 'construction',
                desc: '精通梁木榫卯与废料加固，营地木料设施搭建与扩建效率更高。',
                tags: Object.freeze(['build', 'wood', 'construction']),
                bonusLabel: '木料设施效率 +20%',
            }),
            Object.freeze({
                id: 'spec_resource_eye',
                name: '慧眼拾荒',
                category: 'scavenge',
                desc: '一眼能辨出可拆门框与完好建材，外出搜刮木材与废料更加稳当。',
                tags: Object.freeze(['scavenge', 'wood', 'scrap']),
                bonusLabel: '建材搜刮产出 +15%',
            }),
            Object.freeze({
                id: 'spec_camp_handyman',
                name: '营地百工',
                category: 'maintenance',
                desc: '擅长日常修补屋棚与农具，降低据点设施磨损并提升维护效率。',
                tags: Object.freeze(['repair', 'maintenance', 'camp']),
                bonusLabel: '日常维护修补 +15%',
            }),
        ]),
        skills: Object.freeze(['木构搭建', '废料翻新', '结构加固', '工具锻修']),
        traits: Object.freeze(['巧手木匠', '节俭持家']),
        profileSummary: '手艺扎实的拾荒木工，善于化废为宝与快速搭棚立灶，是白手起家建营的能手。',
    }),
    暗巷猎手: Object.freeze({
        occupation: '暗巷猎手',
        abilities: Object.freeze({ str: 11, dex: 14, con: 11, int: 12, wis: 14, cha: 10 }),
        starterResources: Object.freeze({ food: 2, water: 2 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_alley_step', name: '无声穿巷', category: 'stealth',
                desc: '贴着墙根绕过碎玻璃，趁换哨时穿过封锁线。',
                tags: Object.freeze(['stealth', 'breakout']), bonusLabel: '突围检定 +2',
            }),
            Object.freeze({
                id: 'spec_alley_trace', name: '辨迹寻人', category: 'exploration',
                desc: '从门缝的灰痕和余温辨认有人落脚的屋子。',
                tags: Object.freeze(['recon', 'survivor']), bonusLabel: '遇人与线索 +20%',
            }),
            Object.freeze({
                id: 'spec_alley_strip', name: '静拆门锁', category: 'scavenge',
                desc: '用薄钢片卸下锁舌，连门轴一起带走。',
                tags: Object.freeze(['scavenge', 'scrap']), bonusLabel: '废铁搜刮 +20%',
            }),
        ]),
        skills: Object.freeze(['潜行摸哨', '痕迹辨识', '撬锁拆件', '短刃格斗']),
        traits: Object.freeze(['夜行客', '耳聪目明']),
        profileSummary: '沿旧城小巷搜寻补给的独行客，擅长追踪、潜入与近身突围。',
    }),
    磁暴电工: Object.freeze({
        occupation: '磁暴电工',
        abilities: Object.freeze({ str: 10, dex: 12, con: 12, int: 14, wis: 14, cha: 10 }),
        starterResources: Object.freeze({ scrap: 3, power: 1 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_grid_repair', name: '电网抢修', category: 'engineering',
                desc: '绕过烧毁的配电柜，沿残墙架起临时线路。',
                tags: Object.freeze(['engineering']), bonusLabel: '工程检定 +2',
            }),
            Object.freeze({
                id: 'spec_circuit_test', name: '故障排查', category: 'maintenance',
                desc: '听电机的杂音找出短路点。',
                tags: Object.freeze(['maintenance', 'repair']), bonusLabel: '设施建造 +20%',
            }),
            Object.freeze({
                id: 'spec_coil_recovery', name: '线圈回收', category: 'scavenge',
                desc: '拆下变压器里的铜线和硅钢片。',
                tags: Object.freeze(['salvage', 'scrap']), bonusLabel: '废铁搜刮 +20%',
            }),
        ]),
        skills: Object.freeze(['电路检修', '线圈绕制', '绝缘防护', '脉冲放电']),
        traits: Object.freeze(['心细手稳', '带电作业']),
        profileSummary: '守过变电站的抢修工，靠回收线圈修复电网，也能让废旧电容迸出电弧。',
    }),
    机犬驯手: Object.freeze({
        occupation: '机犬驯手',
        abilities: Object.freeze({ str: 12, dex: 11, con: 14, int: 11, wis: 10, cha: 14 }),
        starterResources: Object.freeze({ food: 2, scrap: 2 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_hound_watch', name: '机犬巡防', category: 'defense',
                desc: '沿墙根布下巡逻路线，轮换封住缺口。',
                tags: Object.freeze(['defense', 'wall']), bonusLabel: '防线值守 +15%',
            }),
            Object.freeze({
                id: 'spec_hound_fetch', name: '废件衔回', category: 'scavenge',
                desc: '让机犬钻进塌陷的车底衔出零件。',
                tags: Object.freeze(['salvage', 'scrap']), bonusLabel: '废铁搜刮 +20%',
            }),
            Object.freeze({
                id: 'spec_hound_track', name: '热源追踪', category: 'exploration',
                desc: '从机犬传回的热斑分辨藏身者与余烬。',
                tags: Object.freeze(['recon', 'survivor']), bonusLabel: '遇人与线索 +20%',
            }),
        ]),
        skills: Object.freeze(['口令指挥', '巡逻布防', '残骸回收', '热源辨识']),
        traits: Object.freeze(['耐力过人', '人犬默契']),
        profileSummary: '带着旧式巡防机犬守过物资站，能调度犬群护卫、寻人和回收零件。',
    }),
    短波联络员: Object.freeze({
        occupation: '短波联络员',
        abilities: Object.freeze({ str: 10, dex: 11, con: 11, int: 12, wis: 14, cha: 14 }),
        starterResources: Object.freeze({ food: 2, medicine: 1 }),
        specialties: Object.freeze([
            Object.freeze({
                id: 'spec_radio_parley', name: '空中交涉', category: 'social',
                desc: '用旧呼号和暗语让陌生人放下戒心。',
                tags: Object.freeze(['social', 'recruit']), bonusLabel: '招募检定 +2',
            }),
            Object.freeze({
                id: 'spec_radio_bearing', name: '短波测向', category: 'exploration',
                desc: '比对信号强弱，圈出求救者的位置。',
                tags: Object.freeze(['recon', 'survivor']), bonusLabel: '遇人与线索 +20%',
            }),
            Object.freeze({
                id: 'spec_radio_relay', name: '哨点联防', category: 'defense',
                desc: '串联各处哨岗，及时通报防线空缺。',
                tags: Object.freeze(['defense', 'wall']), bonusLabel: '防线值守 +15%',
            }),
        ]),
        skills: Object.freeze(['频段监听', '电码破译', '远程交涉', '哨点调度']),
        traits: Object.freeze(['沉着播音', '过耳不忘']),
        profileSummary: '在短波噪声里守听求救信号的联络员，擅长寻找失散者和协调防线。',
    }),
});

export const DEFAULT_PROTAGONIST_PROFILE = Object.freeze({
    occupation: '废土幸存者',
    abilities: Object.freeze({ str: 11, dex: 11, con: 11, int: 11, wis: 12, cha: 11 }),
    starterResources: Object.freeze({}),
    specialties: Object.freeze([
        Object.freeze({
            id: 'spec_wasteland_grit',
            name: '废土求生',
            category: 'survival',
            desc: '在灰烬荒原摸爬滚打练就的应变本能，兼顾外出搜刮与营地统筹。',
            tags: Object.freeze(['survival', 'scavenge']),
            bonusLabel: '通用生存检定 +1',
        }),
        Object.freeze({
            id: 'spec_wasteland_negotiation',
            name: '废土交涉',
            category: 'social',
            desc: '懂得如何在资源匮乏的废土中与陌生幸存者建立基本互信。',
            tags: Object.freeze(['social', 'recruit', 'cha']),
            bonusLabel: '魅力/口才招募检定 +2',
        }),
    ]),
    skills: Object.freeze(['废土求生', '应急搜刮', '营火统筹']),
    traits: Object.freeze(['顽强求生', '沉着应变']),
    profileSummary: '在灰烬废土中摸索前行的幸存者，具备稳健的求生应变与据点统筹能力。',
});

export const STARTER_OCCUPATION_IDS = Object.freeze(Object.keys(PROTAGONIST_OCCUPATION_PROFILES));

const OCCUPATION_ALIASES = Object.freeze({
    工兵: '退役工兵',
    engineer: '退役工兵',
    医护: '战地医护',
    医生: '战地医护',
    medic: '战地医护',
    斥候: '荒原斥候',
    侦察兵: '荒原斥候',
    scout: '荒原斥候',
    木工: '拾荒木工',
    carpenter: '拾荒木工',
    刺客: '暗巷猎手',
    assassin: '暗巷猎手',
    法师: '磁暴电工',
    mage: '磁暴电工',
    召唤师: '机犬驯手',
    summoner: '机犬驯手',
    乐师: '短波联络员',
    吟游诗人: '短波联络员',
    bard: '短波联络员',
});

export function getOccupationProfileTemplate(occupation = '') {
    const raw = cleanText(occupation, 48);
    if (Object.hasOwn(PROTAGONIST_OCCUPATION_PROFILES, raw)) return PROTAGONIST_OCCUPATION_PROFILES[raw];
    const lower = raw.toLowerCase();
    const aliasKey = OCCUPATION_ALIASES[raw] || OCCUPATION_ALIASES[lower];
    if (aliasKey && PROTAGONIST_OCCUPATION_PROFILES[aliasKey]) {
        return PROTAGONIST_OCCUPATION_PROFILES[aliasKey];
    }
    // 旧档中这些泛称由专精规则判定，不因新职业名的子串而改成新模板。
    if (/^(电工|猎手|猎)$/.test(raw)) return DEFAULT_PROTAGONIST_PROFILE;
    for (const key of STARTER_OCCUPATION_IDS) {
        if (raw && (raw.includes(key) || key.includes(raw))) {
            return PROTAGONIST_OCCUPATION_PROFILES[key];
        }
    }
    return DEFAULT_PROTAGONIST_PROFILE;
}

/**
 * 纯函数为主角自动建档：补齐六维 abilities、2~3 项玩法擅长项 specialties、skills、traits 与 profileSummary。
 * 若 rawProtagonist 已带有自定义属性微调，会兼容保留。
 * @param {object} rawProtagonist
 */
export function buildProtagonistProfile(rawProtagonist = {}) {
    const raw = (rawProtagonist && typeof rawProtagonist === 'object') ? rawProtagonist : {};
    const name = cleanText(raw.name || '营长', 40) || '营长';
    const rawOcc = cleanText(raw.occupation || raw.roleTitle || '', 48);
    const tpl = getOccupationProfileTemplate(rawOcc);
    const occupation = rawOcc || tpl.occupation;

    const abilities = {};
    for (const k of ABILITY_KEYS) {
        const baseVal = Number(tpl.abilities[k]) || 11;
        const customVal = raw.abilities && Object.prototype.hasOwnProperty.call(raw.abilities, k)
            ? Number(raw.abilities[k])
            : NaN;
        abilities[k] = Number.isFinite(customVal) ? clampInt(customVal, 6, 20, baseVal) : baseVal;
    }

    let specialties = [];
    if (Array.isArray(raw.specialties) && raw.specialties.length > 0) {
        const seen = new Set();
        for (const item of raw.specialties) {
            if (!item || typeof item !== 'object' || !item.id || !item.name) continue;
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            specialties.push(cloneSpecialty(item));
            if (specialties.length >= 3) break;
        }
    }
    if (specialties.length < 2) {
        const seen = new Set(specialties.map((s) => s.id));
        for (const item of tpl.specialties) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            specialties.push(cloneSpecialty(item));
            if (specialties.length >= 3) break;
        }
    }

    const rawSkills = Array.isArray(raw.skills) ? raw.skills : [];
    const skills = [];
    const seenSkills = new Set();
    for (const s of [...rawSkills, ...tpl.skills]) {
        const clean = cleanText(s, 24);
        if (!clean || seenSkills.has(clean)) continue;
        seenSkills.add(clean);
        skills.push(clean);
        if (skills.length >= 4) break;
    }

    const customTraitText = cleanText(raw.trait || '', 40);
    const rawTraits = Array.isArray(raw.traits) ? raw.traits : [];
    const traits = [];
    const seenTraits = new Set();
    const traitSources = rawTraits.length > 0
        ? [...rawTraits, ...tpl.traits]
        : (customTraitText ? [customTraitText, ...tpl.traits] : [...tpl.traits]);
    for (const t of traitSources) {
        const clean = cleanText(t, 32);
        if (!clean || seenTraits.has(clean)) continue;
        seenTraits.add(clean);
        traits.push(clean);
        if (traits.length >= 2) break;
    }

    const profileSummary = cleanText(raw.profileSummary || '', 180) || tpl.profileSummary;
    const starterResources = { ...(tpl.starterResources || {}) };

    const normalized = {
        ...raw,
        name,
        occupation,
        roleTitle: occupation,
        trait: customTraitText || traits[0] || '',
        bio: cleanText(raw.bio || '', 240),
        appearance: cleanText(raw.appearance || '', 240),
        abilities,
        specialties,
        skills,
        traits,
        profileSummary,
        starterResources,
        autoProfiled: true,
    };
    if (raw.recipe && typeof raw.recipe === 'object') {
        normalized.recipe = structuredClone(raw.recipe);
    }
    return normalized;
}

export function hasProtagonistSpecialty(survivorOrState, idOrTag) {
    const target = String(idOrTag || '').trim().toLowerCase();
    if (!target) return false;
    const lead = survivorOrState?.survivors?.byId?.lead
        || survivorOrState?.protagonist
        || survivorOrState
        || null;
    const list = Array.isArray(lead?.specialties) ? lead.specialties : [];
    return list.some((sp) => (
        String(sp?.id || '').toLowerCase() === target
        || String(sp?.category || '').toLowerCase() === target
        || (Array.isArray(sp?.tags) && sp.tags.some((t) => String(t || '').toLowerCase() === target))
    ));
}
