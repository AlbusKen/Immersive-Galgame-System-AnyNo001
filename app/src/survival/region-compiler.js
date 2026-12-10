// R3 模块化三环探索区域与初始营地 7 大 2.5D 地形确定性编译器（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 防作弊铁律：完全忽略 AI/用户输入中任意伪造的 lootTable 数值与越环稀有资源，严格按 ring 核价钳位；
// - 7 种真实影响玩法的区域特质词典（REGION_TRAITS）；
// - 21 个离线废土区域高质感种子（三环各 7 个），确定性去重抽取与无缝变体扩展；
// - 初始营地 7 大 2.5D 双态地形（Oil + Desk）语义匹配编译器，直连 camp-panel-icons.js 现有 WebP 资产键。

export const REGION_TRAITS = Object.freeze({
    survivor_beacon: Object.freeze({
        id: 'survivor_beacon',
        name: '幸存者信号点',
        shortLabel: '信号点',
        description: '残留旧世无线电中继或求救信标，更容易遭遇落单幸存者。',
        effectSummary: '遇人概率 +25%',
        modifiers: Object.freeze({
            survivorChanceDelta: 0.25,
        }),
    }),
    medical_cache: Object.freeze({
        id: 'medical_cache',
        name: '旧世医务储备',
        shortLabel: '医务储备',
        description: '留有封存相对完好的急救箱与药剂柜，药品搜刮产出大幅提高。',
        effectSummary: '药品产出 ×1.6',
        modifiers: Object.freeze({
            lootMultByResource: Object.freeze({ medicine: 1.6 }),
        }),
    }),
    scrap_vein: Object.freeze({
        id: 'scrap_vein',
        name: '废铁构件富矿',
        shortLabel: '废铁富矿',
        description: '密集的钢架与废弃机械构件，适合拆解大量废铁与钢材。',
        effectSummary: '废铁/钢材产出 ×1.5',
        modifiers: Object.freeze({
            lootMultByResource: Object.freeze({ scrap: 1.5, alloy: 1.5 }),
        }),
    }),
    ambush_chokepoint: Object.freeze({
        id: 'ambush_chokepoint',
        name: '高危伏击地形',
        shortLabel: '高危伏击',
        description: '狭窄隘口与多层掩体极易遭遇伏击，但击退敌人后战利品更丰厚。',
        effectSummary: '遇敌率 +15%，胜出战利品 ×1.4',
        modifiers: Object.freeze({
            encounterRateDelta: 0.15,
            victoryLootMult: 1.4,
        }),
    }),
    acid_haze: Object.freeze({
        id: 'acid_haze',
        name: '酸雾滞留带',
        shortLabel: '酸雾滞留',
        description: '低洼处弥漫腐蚀性酸雾，体精消耗上升，但化工品与精密零件掉率提高。',
        effectSummary: '额外体精消耗 +10，化工/零件掉率 ×1.5',
        modifiers: Object.freeze({
            extraStaminaCost: 10,
            lootMultByResource: Object.freeze({ chemical: 1.5, component: 1.5 }),
        }),
    }),
    tech_relics: Object.freeze({
        id: 'tech_relics',
        name: '旧世蓝图残片',
        shortLabel: '蓝图残片',
        description: '散落旧时代工程图纸与芯片残片，首次探索必得额外科技点数。',
        effectSummary: '首探必得科技点数 +15',
        modifiers: Object.freeze({
            firstExploreTechPoints: 15,
        }),
    }),
    quiet_scavenge: Object.freeze({
        id: 'quiet_scavenge',
        name: '隐蔽拾荒路线',
        shortLabel: '隐蔽路线',
        description: '偏僻绕行通道人迹罕至，大幅压低遇敌率，适合单人安全摸物资。',
        effectSummary: '遇敌率 -15%，单人安全摸物资',
        modifiers: Object.freeze({
            encounterRateDelta: -0.15,
            soloSafeBonus: true,
        }),
    }),
});

export const VALID_REGION_TRAIT_IDS = Object.freeze(Object.keys(REGION_TRAITS));
const VALID_REGION_TRAIT_SET = new Set(VALID_REGION_TRAIT_IDS);

// 探索区域生物群系白名单 -> camp-panel-icons.js 真实 WebP 原画键（绝不产生无图黑框）
export const REGION_BIOME_BG_MAP = Object.freeze({
    highway: 'bgAshHighway',
    urban_ruin: 'bgSupermarket',
    industrial: 'bgRustedOutpost',
    clinic_ruin: 'bgClinic',
    forest: 'bgForestRuins',
    ambush_zone: 'bgRaiderAmbush',
    cold_bunker: 'bgColdNight',
});

export const VALID_REGION_BIOMES = Object.freeze(Object.keys(REGION_BIOME_BG_MAP));
const VALID_REGION_BIOME_SET = new Set(VALID_REGION_BIOMES);

const DANGER_RANK = Object.freeze({
    low: 0,
    medium: 1,
    high: 2,
    extreme: 3,
});

// 三环防作弊核价与边界预算表
export const RING_BUDGET_CONFIG = Object.freeze({
    1: Object.freeze({
        ring: 1,
        label: '近郊环',
        travelSlotsMin: 1,
        travelSlotsMax: 2,
        allowedDangers: Object.freeze(['low', 'medium']),
        defaultDanger: 'low',
        allowedResources: Object.freeze(['food', 'water', 'wood', 'scrap', 'medicine', 'fuel']),
        fallbackResources: Object.freeze(['scrap', 'food', 'water', 'wood']),
        maxResourceEntries: 4,
        baseSurvivorChance: 0.32,
        lootRanges: Object.freeze({
            food: Object.freeze({ base: [1, 3], capMax: 4 }),
            water: Object.freeze({ base: [1, 3], capMax: 4 }),
            wood: Object.freeze({ base: [1, 3], capMax: 4 }),
            scrap: Object.freeze({ base: [1, 3], capMax: 5 }),
            medicine: Object.freeze({ base: [0, 1], capMax: 3 }),
            fuel: Object.freeze({ base: [0, 1], capMax: 2 }),
        }),
    }),
    2: Object.freeze({
        ring: 2,
        label: '中环工业',
        travelSlotsMin: 2,
        travelSlotsMax: 3,
        allowedDangers: Object.freeze(['medium', 'high']),
        defaultDanger: 'medium',
        allowedResources: Object.freeze(['food', 'water', 'wood', 'scrap', 'medicine', 'fuel', 'alloy', 'component']),
        fallbackResources: Object.freeze(['scrap', 'fuel', 'alloy', 'component']),
        maxResourceEntries: 4,
        baseSurvivorChance: 0.28,
        lootRanges: Object.freeze({
            food: Object.freeze({ base: [1, 4], capMax: 5 }),
            water: Object.freeze({ base: [1, 4], capMax: 5 }),
            wood: Object.freeze({ base: [2, 4], capMax: 6 }),
            scrap: Object.freeze({ base: [2, 5], capMax: 8 }),
            medicine: Object.freeze({ base: [1, 2], capMax: 4 }),
            fuel: Object.freeze({ base: [1, 3], capMax: 4 }),
            alloy: Object.freeze({ base: [1, 2], capMax: 4 }),
            component: Object.freeze({ base: [1, 2], capMax: 4 }),
        }),
    }),
    3: Object.freeze({
        ring: 3,
        label: '禁区环',
        travelSlotsMin: 3,
        travelSlotsMax: 4,
        allowedDangers: Object.freeze(['high', 'extreme']),
        defaultDanger: 'high',
        allowedResources: Object.freeze(['food', 'water', 'wood', 'scrap', 'medicine', 'fuel', 'alloy', 'component', 'chemical', 'core_cell']),
        fallbackResources: Object.freeze(['alloy', 'component', 'chemical', 'core_cell']),
        maxResourceEntries: 5,
        baseSurvivorChance: 0.22,
        lootRanges: Object.freeze({
            food: Object.freeze({ base: [2, 4], capMax: 6 }),
            water: Object.freeze({ base: [2, 4], capMax: 6 }),
            wood: Object.freeze({ base: [2, 5], capMax: 7 }),
            scrap: Object.freeze({ base: [3, 6], capMax: 10 }),
            medicine: Object.freeze({ base: [1, 3], capMax: 5 }),
            fuel: Object.freeze({ base: [2, 4], capMax: 6 }),
            alloy: Object.freeze({ base: [2, 4], capMax: 6 }),
            component: Object.freeze({ base: [2, 4], capMax: 6 }),
            chemical: Object.freeze({ base: [1, 3], capMax: 5 }),
            core_cell: Object.freeze({ base: [1, 2], capMax: 3 }),
        }),
    }),
});

const BIOME_DEFAULT_FOCUS = Object.freeze({
    highway: Object.freeze(['scrap', 'fuel', 'component', 'food']),
    urban_ruin: Object.freeze(['food', 'water', 'scrap', 'medicine']),
    industrial: Object.freeze(['scrap', 'alloy', 'component', 'fuel']),
    clinic_ruin: Object.freeze(['medicine', 'water', 'chemical', 'food']),
    forest: Object.freeze(['wood', 'food', 'water', 'medicine']),
    ambush_zone: Object.freeze(['scrap', 'fuel', 'alloy', 'medicine']),
    cold_bunker: Object.freeze(['core_cell', 'component', 'chemical', 'medicine', 'fuel']),
});

const BIOME_KEYWORDS = Object.freeze({
    highway: ['国道', '高速', '高架', '公路', '收费站', '桥', '加油站', '服务区', '铁路', '编组站', '转运站', 'highway', 'road', 'rail'],
    urban_ruin: ['地铁', '商超', '超市', '冷库', '农贸', '社区', '学校', '礼堂', '街区', '小区', '废墟', 'urban', 'market', 'metro'],
    industrial: ['厂', '五金', '泵站', '水库', '冷却塔', '热电', '化肥', '机械', '维修坞', '变电', '工业', '仓库', 'industrial', 'factory'],
    clinic_ruin: ['医院', '诊所', '卫生所', '医务', '药房', '隔离', '分诊', '生物', 'clinic', 'hospital', 'medical'],
    forest: ['林', '伐木', '树林', '松林', '山谷', '荒野', '湿地', 'forest', 'woods', 'logging'],
    ambush_zone: ['伏击', '匪', '掠夺', '装甲', '列车残骸', '隘口', '哨卡', '战壕', 'ambush', 'raider'],
    cold_bunker: ['掩体', '地堡', '防空', '核备', '科研', '穹顶', '信号塔', '铁塔', '深井', 'bunker', 'dome', 'vault', 'tower'],
});

const RESOURCE_ALIASES = Object.freeze({
    meds: 'medicine',
    med: 'medicine',
    steel: 'alloy',
    iron: 'scrap',
    metal: 'scrap',
    parts: 'component',
    chem: 'chemical',
    chemicals: 'chemical',
    core: 'core_cell',
    battery: 'core_cell',
    ration: 'food',
});

// 21 个离线废土区域种子库（三环各 7 个）
export const PROCEDURAL_REGION_SEEDS = Object.freeze([
    // Ring 1（近郊环 - 7 个）
    Object.freeze({
        id: 'reg_r1_metro_transfer',
        name: '锈蚀地铁二号换乘站',
        ring: 1,
        biome: 'urban_ruin',
        danger: 'low',
        travelSlots: 1,
        description: '半塌的地下换乘大厅积着浅水，报停的售票机与铁皮便利亭还留有未拆完的物资。',
        rumor: '拾荒老手说西侧换乘通道夜间有回声，但不像是变异体，倒像有人敲铁管。',
        landmarks: Object.freeze(['半淹售票厅', '倾倒自动贩卖机', '二号换乘闸机']),
        factionPresence: '零散拾荒者',
        traitIds: Object.freeze(['quiet_scavenge', 'scrap_vein']),
        focusResources: Object.freeze(['scrap', 'food', 'water']),
    }),
    Object.freeze({
        id: 'reg_r1_dry_reservoir_pump',
        name: '干涸水库旧泵站',
        ring: 1,
        biome: 'industrial',
        danger: 'low',
        travelSlots: 1,
        description: '干裂坝底的混凝土泵房里横着老式抽水机，蓄水池底仍渗着能过滤的地下水。',
        rumor: '值班室铁柜还没被撬开，据说里面封着维修扳手和两桶防锈机油。',
        landmarks: Object.freeze(['龟裂泄洪槽', '老式离心泵房', '值班室工具柜']),
        factionPresence: '无明确势力',
        traitIds: Object.freeze(['scrap_vein']),
        focusResources: Object.freeze(['water', 'scrap', 'fuel']),
    }),
    Object.freeze({
        id: 'reg_r1_school_auditorium',
        name: '废旧中学避难礼堂',
        ring: 1,
        biome: 'clinic_ruin',
        danger: 'low',
        travelSlots: 1,
        description: '灾变初期曾作临时安置点，礼堂舞台下仍码放着几箱受潮绷带与应急广播设备。',
        rumor: '广播室屋顶的喇叭隔三岔五会响起半段录播求救信号，吸引过不少过路难民。',
        landmarks: Object.freeze(['红砖教学楼', '临时救护台', '残破广播室']),
        factionPresence: '零星过路难民',
        traitIds: Object.freeze(['survivor_beacon', 'medical_cache']),
        focusResources: Object.freeze(['medicine', 'food', 'water']),
    }),
    Object.freeze({
        id: 'reg_r1_highway_yard',
        name: '国道沿线旧货场',
        ring: 1,
        biome: 'highway',
        danger: 'medium',
        travelSlots: 2,
        description: '坍塌彩钢棚下停满报废货车与锈蚀集装箱，油箱残留的柴油与钢板随处可见。',
        rumor: '北口卡车驾驶室里常有野狗筑窝，但只要绕走排水沟就能安稳摸走几袋铁料。',
        landmarks: Object.freeze(['倾覆平板卡车', '地磅值班亭', '铁皮集装箱群']),
        factionPresence: '游荡野犬与拾荒散户',
        traitIds: Object.freeze(['scrap_vein', 'quiet_scavenge']),
        focusResources: Object.freeze(['scrap', 'fuel', 'wood']),
    }),
    Object.freeze({
        id: 'reg_r1_bridge_cold_storage',
        name: '断桥农贸冷库',
        ring: 1,
        biome: 'urban_ruin',
        danger: 'medium',
        travelSlots: 2,
        description: '紧邻塌桥的厚壁冷库早已断电，但夹层仓库里仍能翻出密封罐头与成捆木托盘。',
        rumor: '冷库装卸平台阴影深重，偶尔能撞见同样来翻找干粮的孤身行商。',
        landmarks: Object.freeze(['厚重保温铁门', '塌陷装卸月台', '干货夹层仓']),
        factionPresence: '散客拾荒队',
        traitIds: Object.freeze(['quiet_scavenge']),
        focusResources: Object.freeze(['food', 'wood', 'water']),
    }),
    Object.freeze({
        id: 'reg_r1_forest_logging_post',
        name: '林缘老伐木站',
        ring: 1,
        biome: 'forest',
        danger: 'low',
        travelSlots: 1,
        description: '枯黄林带边缘的原木堆场还留着成垛松木与半截锯木机，林间溪沟尚有活水。',
        rumor: '瞭望木塔上有人挂过褪色红布条，像是给失散同伴留的会合记号。',
        landmarks: Object.freeze(['原木楞场', '林间瞭望木塔', '旧锯木棚']),
        factionPresence: '猎户残部偶有出没',
        traitIds: Object.freeze(['quiet_scavenge', 'survivor_beacon']),
        focusResources: Object.freeze(['wood', 'food', 'water']),
    }),
    Object.freeze({
        id: 'reg_r1_suburb_clinic_annex',
        name: '近郊社区卫生所',
        ring: 1,
        biome: 'clinic_ruin',
        danger: 'medium',
        travelSlots: 2,
        description: '两层白瓷砖小楼被藤蔓半掩，药房铁门虽然变形，但内间冷链柜仍锁着不少基础药剂。',
        rumor: '二楼输液室窗帘总被风吹动，据说有人把备用急救包藏在了吊顶夹层里。',
        landmarks: Object.freeze(['白砖挂号大厅', '铁栅药剂室', '后院医疗废料棚']),
        factionPresence: '低危游荡感染体',
        traitIds: Object.freeze(['medical_cache']),
        focusResources: Object.freeze(['medicine', 'water', 'scrap']),
    }),

    // Ring 2（中环工业 - 7 个）
    Object.freeze({
        id: 'reg_r2_redbrick_hardware',
        name: '红砖重型五金厂',
        ring: 2,
        biome: 'industrial',
        danger: 'medium',
        travelSlots: 2,
        description: '高耸锯齿屋顶下的冲压车间布满厚灰，货架上成箱标准紧固件与合金棒材保存完好。',
        rumor: '龙门吊还悬着半截钢锭，贸然弄出大动静会引来盘踞在模具间的掠夺者。',
        landmarks: Object.freeze(['冲压主车间', '悬空龙门吊', '成品合金货架']),
        factionPresence: '铁锈帮外围侦察哨',
        traitIds: Object.freeze(['scrap_vein']),
        focusResources: Object.freeze(['scrap', 'alloy', 'component']),
    }),
    Object.freeze({
        id: 'reg_r2_viaduct_rail_yard',
        name: '高架下铁路编组站',
        ring: 2,
        biome: 'highway',
        danger: 'high',
        travelSlots: 3,
        description: '交错钢轨上停满脱轨闷罐车，高架桥墩阴影构成天然伏击走廊，车厢里藏着军民两用物资。',
        rumor: '掠夺者常把抢来的战利品暂存在三号车厢，但高架上方总有暗哨盯着道岔。',
        landmarks: Object.freeze(['脱轨闷罐车列', '信号楼道岔台', '高架桥墩暗哨']),
        factionPresence: '武装掠夺团伙',
        traitIds: Object.freeze(['ambush_chokepoint', 'scrap_vein']),
        focusResources: Object.freeze(['alloy', 'fuel', 'scrap']),
    }),
    Object.freeze({
        id: 'reg_r2_thermal_cooling_tower',
        name: '废弃热电冷却塔',
        ring: 2,
        biome: 'industrial',
        danger: 'high',
        travelSlots: 3,
        description: '双曲线巨塔底部积着刺鼻微酸凝水，主控室仪表面板和精密继电器仍闪烁余晖。',
        rumor: '工程师撤离前把整套锅炉改造图纸锁进了控制室保险柜，至今无人解开。',
        landmarks: Object.freeze(['双曲线冷却塔', '酸雾集水井', '涡轮主控室']),
        factionPresence: '强酸腐蚀环境',
        traitIds: Object.freeze(['acid_haze', 'tech_relics']),
        focusResources: Object.freeze(['component', 'alloy', 'fuel']),
    }),
    Object.freeze({
        id: 'reg_r2_fertilizer_depot',
        name: '旧城化肥原料库',
        ring: 2,
        biome: 'industrial',
        danger: 'medium',
        travelSlots: 2,
        description: '刺鼻氨味与酸雾在破损储罐间飘散，仓库角落仍堆着密封完好的耐蚀阀门与精密泵件。',
        rumor: '戴好湿布面罩快速进出，能从配料车间顺走不少完好的工业零件。',
        landmarks: Object.freeze(['破损球形储罐', '配料传输皮带', '耐蚀阀门库']),
        factionPresence: '无固定人类势力',
        traitIds: Object.freeze(['acid_haze']),
        focusResources: Object.freeze(['component', 'scrap', 'fuel']),
    }),
    Object.freeze({
        id: 'reg_r2_diesel_transfer_hub',
        name: '环城柴油转运站',
        ring: 2,
        biome: 'highway',
        danger: 'high',
        travelSlots: 2,
        description: '四座大型卧式油罐仍余存可用柴油，但进出站口仅有一条狭窄涵洞，极易被堵截。',
        rumor: '谁能守住油泵闸阀半小时，就能灌满一整车厢的高标号柴油。',
        landmarks: Object.freeze(['卧式储油罐区', '窄口涵洞闸道', '加压油泵房']),
        factionPresence: '燃油帮巡逻队',
        traitIds: Object.freeze(['ambush_chokepoint']),
        focusResources: Object.freeze(['fuel', 'scrap', 'alloy']),
    }),
    Object.freeze({
        id: 'reg_r2_collapsed_mech_dock',
        name: '坍塌机械维修坞',
        ring: 2,
        biome: 'industrial',
        danger: 'medium',
        travelSlots: 3,
        description: '半塌重型维修地沟里架着未完工的工程车，车床旁的蓝图抽屉与轴承箱几乎未被翻动。',
        rumor: '地沟深处卡着一台旧世数控铣床，光是拆下它的伺服模块就够工坊用上大半月。',
        landmarks: Object.freeze(['重型维修地沟', '半毁工程车架', '工具图纸间']),
        factionPresence: '偶有独行技师造访',
        traitIds: Object.freeze(['scrap_vein', 'tech_relics']),
        focusResources: Object.freeze(['component', 'alloy', 'scrap']),
    }),
    Object.freeze({
        id: 'reg_r2_quarantine_triage_ward',
        name: '隔离区野战分诊楼',
        ring: 2,
        biome: 'clinic_ruin',
        danger: 'high',
        travelSlots: 2,
        description: '铁丝网围合的应急分诊楼仍挂着红十字破旗，负压病房外留有成箱抗生素与无线电台。',
        rumor: '夜里常能截获来自三楼值班室的短波摩尔斯电码，似乎还有医护幸存者藏身。',
        landmarks: Object.freeze(['铁丝网检疫门', '负压病房走廊', '三楼短波室']),
        factionPresence: '失联救援队残存痕迹',
        traitIds: Object.freeze(['medical_cache', 'survivor_beacon']),
        focusResources: Object.freeze(['medicine', 'component', 'water']),
    }),

    // Ring 3（禁区环 - 7 个）
    Object.freeze({
        id: 'reg_r3_north_signal_tower',
        name: '北坡旧世信号铁塔',
        ring: 3,
        biome: 'cold_bunker',
        danger: 'high',
        travelSlots: 3,
        description: '寒风呼啸的北坡孤峰上矗立着百米微波铁塔，地下机房的备份电池阵列仍在低功率嗡鸣。',
        rumor: '铁塔每隔七十二小时会向全频段播发一次加密导航信标，引来各方高手汇聚。',
        landmarks: Object.freeze(['百米微波铁塔', '防寒地下机房', '加密中继柜']),
        factionPresence: '不明高阶通讯者',
        traitIds: Object.freeze(['survivor_beacon', 'tech_relics']),
        focusResources: Object.freeze(['core_cell', 'component', 'alloy']),
    }),
    Object.freeze({
        id: 'reg_r3_deep_fallout_bunker',
        name: '深井核备防空掩体',
        ring: 3,
        biome: 'cold_bunker',
        danger: 'extreme',
        travelSlots: 4,
        description: '厚重防爆铅门半掩着通往地下三层的斜井，恒温舱内封存着军规电池核心与急救血清。',
        rumor: '自动防御炮台虽已老化，但触发激光绊线仍会让整支小队陷入九死一生。',
        landmarks: Object.freeze(['防爆铅门斜井', '地下三层恒温库', '休眠炮塔走廊']),
        factionPresence: '残留自动防卫系统',
        traitIds: Object.freeze(['tech_relics', 'medical_cache']),
        focusResources: Object.freeze(['core_cell', 'medicine', 'alloy']),
    }),
    Object.freeze({
        id: 'reg_r3_scorched_research_dome',
        name: '焦土科研穹顶遗址',
        ring: 3,
        biome: 'cold_bunker',
        danger: 'extreme',
        travelSlots: 4,
        description: '裂开的蜂窝玻璃穹顶下弥漫淡黄酸雾，实验台残骸中散落着未烧毁的合成溶剂与技术光盘。',
        rumor: '核心实验室的生物锁已经失效，但空气里的挥发酸剂会在半小时内啃穿普通护具。',
        landmarks: Object.freeze(['破裂玻璃穹顶', '中央合成实验台', '数据档案冷室']),
        factionPresence: '高浓度酸雾与变异体',
        traitIds: Object.freeze(['tech_relics', 'acid_haze']),
        focusResources: Object.freeze(['chemical', 'core_cell', 'component']),
    }),
    Object.freeze({
        id: 'reg_r3_hv_grid_nexus',
        name: '高压变电禁区中枢',
        ring: 3,
        biome: 'industrial',
        danger: 'high',
        travelSlots: 3,
        description: '巨型瓷瓶绝缘子间偶有残余电弧噼啪作响，主变电站库房堆满超导线圈与特种合金。',
        rumor: '只要避开雨天进场，就能拆下整组军用级电容模块与高纯度结构钢。',
        landmarks: Object.freeze(['超高压开关场', '主变压器坑道', '备件恒湿库']),
        factionPresence: '高压电弧与机械游荡体',
        traitIds: Object.freeze(['tech_relics', 'scrap_vein']),
        focusResources: Object.freeze(['core_cell', 'alloy', 'component']),
    }),
    Object.freeze({
        id: 'reg_r3_armored_train_wreck',
        name: '倾覆装甲列车残骸',
        ring: 3,
        biome: 'ambush_zone',
        danger: 'extreme',
        travelSlots: 4,
        description: '脱轨侧翻的重装甲补给专列横亘在焦土峡谷中，车体厚钢板成了精锐掠夺团的天然堡垒。',
        rumor: '头节动力车厢里锁着反应堆蓄电芯，谁打穿掠夺团防线谁就能搬空整列车厢。',
        landmarks: Object.freeze(['侧翻重装车头', '焦土峡谷隘口', '军备密封车厢']),
        factionPresence: '精锐装甲掠夺团',
        traitIds: Object.freeze(['ambush_chokepoint', 'scrap_vein']),
        focusResources: Object.freeze(['alloy', 'core_cell', 'fuel']),
    }),
    Object.freeze({
        id: 'reg_r3_acid_bio_vault',
        name: '酸雾地下生物库',
        ring: 3,
        biome: 'clinic_ruin',
        danger: 'extreme',
        travelSlots: 4,
        description: '泄露的化学中和槽让整条地下走廊雾气腾腾，但低温标本库内仍存有成批高阶制剂与化工原液。',
        rumor: '穿过两道气密闸门就是药剂冷藏库，不过闸门另一侧总传出沉重的抓挠声。',
        landmarks: Object.freeze(['泄露中和池', '双层气密闸门', '低温药剂冷藏库']),
        factionPresence: '剧毒酸雾与高阶变异体',
        traitIds: Object.freeze(['acid_haze', 'medical_cache']),
        focusResources: Object.freeze(['chemical', 'medicine', 'component']),
    }),
    Object.freeze({
        id: 'reg_r3_ashen_pine_radar',
        name: '焦松林旧雷达哨群',
        ring: 3,
        biome: 'forest',
        danger: 'high',
        travelSlots: 3,
        description: '黑焦枯松林深处隐藏着三座伪装雷达掩体，林间布满老旧警戒诡雷，却也传来断续人声电台。',
        rumor: '侦察兵在雷达基座下发现过特种燃料桶与完整电路板，只是林子里伏兵难防。',
        landmarks: Object.freeze(['伪装雷达穹顶', '枯松诡雷带', '地下指挥哨所']),
        factionPresence: '敌对武装游骑兵',
        traitIds: Object.freeze(['ambush_chokepoint', 'survivor_beacon']),
        focusResources: Object.freeze(['fuel', 'component', 'chemical']),
    }),
]);

const VARIANT_SECTOR_SUFFIXES = Object.freeze([
    '东翼', '西区', '北段', '南口', '深层', '外围', '旧段', '二号坑', '支线', '副楼',
]);

// 初始营地 7 大 2.5D 双态地形字典（直连 camp-panel-icons.js 真实彩绘 Oil + 牛皮纸 Desk 资产键）
export const CAMP_TERRAIN_CATALOG = Object.freeze({
    brick_kiln: Object.freeze({
        terrainId: 'brick_kiln',
        name: '旧砖窖高地',
        oilArtKey: 'isoTerrain',
        deskArtKey: 'deskMapBg',
        traits: Object.freeze(['均衡防寒', '夜间士气 +2']),
        bonuses: Object.freeze({
            coldResist: 0.15,
            nightMoraleDelta: 2,
        }),
        summary: '背风向阳的旧砖窖高地，格局均衡且防寒保温，夜间营地士气额外 +2。',
        keywords: Object.freeze(['旧砖窖', '砖窖', '砖窑', '瓦窑', '窑洞', '红砖', '高地', '荒坡', '坡地', '丘陵', 'brick_kiln', 'kiln', 'brick', 'hill']),
    }),
    riverbank: Object.freeze({
        terrainId: 'riverbank',
        name: '河岸净水滩',
        oilArtKey: 'zoneRiverOil',
        deskArtKey: 'zoneRiverDesk',
        traits: Object.freeze(['水源富集', '集水井产出 +25%']),
        bonuses: Object.freeze({
            wellOutputMult: 1.25,
            waterYieldBonus: 0.25,
        }),
        summary: '紧邻浅滩活水的河岸据点，地下水脉充沛，集水井产出提升 +25%。',
        keywords: Object.freeze(['河岸', '净水滩', '河滩', '溪谷', '水库', '堤坝', '码头', '渡口', '江畔', '湖畔', '溪边', '水边', '河边', '河流', '河', '江', '溪', '湖', '滩', 'riverbank', 'river', 'bank', 'lake', 'dock', 'waterfront']),
    }),
    farmland: Object.freeze({
        terrainId: 'farmland',
        name: '荒废农田谷地',
        oilArtKey: 'zoneFarmOil',
        deskArtKey: 'zoneFarmDesk',
        traits: Object.freeze(['耕作肥沃', '菜圃口粮产出 +25%']),
        bonuses: Object.freeze({
            gardenOutputMult: 1.25,
            foodYieldBonus: 0.25,
        }),
        summary: '土层深厚尚存肥力的荒废农田谷地，适宜开垦种植，菜圃与口粮产出提升 +25%。',
        keywords: Object.freeze(['荒废农田', '农田', '谷地', '农场', '耕地', '田野', '粮仓', '果园', '温室', '大棚', '菜园', '菜圃', '庄稼', '农庄', '牧场', '田', 'farmland', 'farm', 'field', 'valley', 'orchard', 'greenhouse']),
    }),
    scrapyard: Object.freeze({
        terrainId: 'scrapyard',
        name: '废弃厂区/废铁场',
        oilArtKey: 'zoneScrapyardOil',
        deskArtKey: 'zoneScrapyardDesk',
        traits: Object.freeze(['拆解富集', '废铁与工棚产出 +25%']),
        bonuses: Object.freeze({
            salvageOutputMult: 1.25,
            scrapYieldBonus: 0.25,
        }),
        summary: '遍布废弃机床与钢架的旧厂区废铁场，拆解料源充沛，废铁与工棚产出提升 +25%。',
        keywords: Object.freeze(['废铁场', '废铁厂', '废弃厂区', '厂区', '工厂', '车间', '修理厂', '汽修厂', '废品站', '钢厂', '五金厂', '堆场', '工棚', '船坞', '冶炼', '废铁', '工业区', 'scrapyard', 'scrap', 'factory', 'workshop', 'industrial', 'junkyard']),
    }),
    highway_gate: Object.freeze({
        terrainId: 'highway_gate',
        name: '旧国道关口/高架桥',
        oilArtKey: 'zoneGateOil',
        deskArtKey: 'zoneGateDesk',
        traits: Object.freeze(['易守难攻', '防线 +15%', '探索耗时 -15%']),
        bonuses: Object.freeze({
            defenseMult: 1.15,
            expeditionTravelMult: 0.85,
        }),
        summary: '扼守旧国道关口与高架桥墩的交通咽喉，易守难攻，防线 +15% 且外出探索耗时 -15%。',
        keywords: Object.freeze(['国道关口', '旧国道', '高架桥', '高架', '国道', '高速', '收费站', '检查站', '关口', '公路', '立交桥', '桥墩', '大桥', '桥梁', '服务区', '隧道', 'highway_gate', 'highway', 'overpass', 'gate', 'bridge', 'road', 'toll']),
    }),
    fortress_wall: Object.freeze({
        terrainId: 'fortress_wall',
        name: '旧哨站/残垣堡垒',
        oilArtKey: 'zoneWallOil',
        deskArtKey: 'zoneWallDesk',
        traits: Object.freeze(['固若金汤', '营地基础防御 +10', '设施磨损 -15%']),
        bonuses: Object.freeze({
            baseDefenseDelta: 10,
            wearRateMult: 0.85,
        }),
        summary: '依托钢筋混凝土残垣与旧哨站修筑的坚固堡垒，营地基础防御 +10、设施磨损 -15%。',
        keywords: Object.freeze(['残垣堡垒', '旧哨站', '哨站', '堡垒', '残垣', '要塞', '围墙', '城墙', '哨所', '军营', '营房', '防空洞', '工事', '警局', '监狱', '地堡', '碉堡', 'fortress_wall', 'fortress', 'wall', 'outpost', 'bunker', 'bastion', 'barracks']),
    }),
    substation: Object.freeze({
        terrainId: 'substation',
        name: '旧变电站/工业电站',
        oilArtKey: 'zoneSubstationOil',
        deskArtKey: 'zoneSubstationDesk',
        traits: Object.freeze(['旧世电网余脉', '初始供电 +2 kW', '科技研发 +15%']),
        bonuses: Object.freeze({
            initialPowerKw: 2,
            techResearchMult: 1.15,
        }),
        summary: '保留完整配电母线与余电回路的旧世变电站，初始自带 +2 kW 供电且科技研发速度 +15%。',
        keywords: Object.freeze(['工业电站', '旧变电站', '变电站', '发电站', '发电厂', '热电厂', '电站', '配电所', '电网', '高压电', '变压器', '机房', '电力', 'substation', 'powerplant', 'power', 'grid', 'electric', 'generator']),
    }),
});

export const VALID_CAMP_TERRAIN_IDS = Object.freeze(Object.keys(CAMP_TERRAIN_CATALOG));
const VALID_CAMP_TERRAIN_SET = new Set(VALID_CAMP_TERRAIN_IDS);

const TERRAIN_ID_ALIASES = Object.freeze({
    yard: 'brick_kiln',
    kiln: 'brick_kiln',
    default: 'brick_kiln',
    river: 'riverbank',
    farm: 'farmland',
    scrap: 'scrapyard',
    gate: 'highway_gate',
    highway: 'highway_gate',
    wall: 'fortress_wall',
    fortress: 'fortress_wall',
    power: 'substation',
    electric: 'substation',
});

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function clampInt(v, lo, hi, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n)));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

function cleanText(text, maxLen = 200) {
    return String(text ?? '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function fnv1aHash(input) {
    const str = String(input ?? '');
    let h = 2166136261 | 0;
    for (let i = 0; i < str.length; i += 1) {
        h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    }
    return h >>> 0;
}

function toSet(input) {
    if (!input) return new Set();
    if (input instanceof Set) return new Set([...input].map((x) => String(x || '').trim()).filter(Boolean));
    if (Array.isArray(input)) return new Set(input.map((x) => String(x || '').trim()).filter(Boolean));
    return new Set();
}

function normalizeRing(ring, fallback = 1) {
    return clampInt(ring, 1, 3, fallback);
}

function normalizeResourceKey(raw) {
    const k = String(raw || '').trim().toLowerCase();
    return RESOURCE_ALIASES[k] || k;
}

function resolveBiome(rawProposal, ring, seedHash) {
    const direct = String(rawProposal?.biome || '').trim().toLowerCase();
    if (VALID_REGION_BIOME_SET.has(direct)) return direct;

    // 尝试从中文描述与名称语义匹配 7 大白名单群系
    const text = [
        rawProposal?.biome,
        rawProposal?.name,
        rawProposal?.description,
        rawProposal?.rumor,
        ...(Array.isArray(rawProposal?.landmarks) ? rawProposal.landmarks : []),
    ].filter(Boolean).join(' ').toLowerCase();

    let bestBiome = '';
    let bestScore = 0;
    for (const biome of VALID_REGION_BIOMES) {
        let score = 0;
        for (const kw of BIOME_KEYWORDS[biome]) {
            if (text.includes(kw.toLowerCase())) {
                score += kw.length >= 2 ? kw.length * 2 : 1;
            }
        }
        if (score > bestScore) {
            bestScore = score;
            bestBiome = biome;
        }
    }
    if (bestBiome) return bestBiome;

    const ringDefaults = {
        1: ['urban_ruin', 'highway', 'forest', 'clinic_ruin'],
        2: ['industrial', 'highway', 'clinic_ruin', 'urban_ruin'],
        3: ['cold_bunker', 'ambush_zone', 'industrial', 'clinic_ruin'],
    };
    const candidates = ringDefaults[ring] || VALID_REGION_BIOMES;
    return candidates[seedHash % candidates.length];
}

function resolveDanger(rawDanger, ring, seedHash) {
    const cfg = RING_BUDGET_CONFIG[ring];
    const clean = String(rawDanger || '').trim().toLowerCase();
    if (cfg.allowedDangers.includes(clean)) return clean;

    if (Object.prototype.hasOwnProperty.call(DANGER_RANK, clean)) {
        const wantedRank = DANGER_RANK[clean];
        const minRank = DANGER_RANK[cfg.allowedDangers[0]];
        const maxRank = DANGER_RANK[cfg.allowedDangers[cfg.allowedDangers.length - 1]];
        if (wantedRank < minRank) return cfg.allowedDangers[0];
        if (wantedRank > maxRank) return cfg.allowedDangers[cfg.allowedDangers.length - 1];
    }

    return cfg.allowedDangers[seedHash % cfg.allowedDangers.length] || cfg.defaultDanger;
}

function resolveTraitIds(rawProposal, biome, ring, seedHash) {
    const rawList = Array.isArray(rawProposal?.traitIds)
        ? rawProposal.traitIds
        : (Array.isArray(rawProposal?.traits) ? rawProposal.traits.map((t) => (typeof t === 'string' ? t : t?.id)) : []);

    const out = [];
    const seen = new Set();
    for (const item of rawList) {
        const id = String(item || '').trim().toLowerCase();
        if (!VALID_REGION_TRAIT_SET.has(id) || seen.has(id)) continue;
        // 互斥保护：同一区域不同时拥有「高危伏击」与「隐蔽拾荒」
        if (id === 'quiet_scavenge' && seen.has('ambush_chokepoint')) continue;
        if (id === 'ambush_chokepoint' && seen.has('quiet_scavenge')) continue;
        seen.add(id);
        out.push(id);
        if (out.length >= 2) break;
    }

    if (out.length === 0) {
        const biomeTraitPools = {
            highway: ['scrap_vein', 'quiet_scavenge', 'ambush_chokepoint'],
            urban_ruin: ['quiet_scavenge', 'survivor_beacon', 'scrap_vein'],
            industrial: ['scrap_vein', 'acid_haze', 'tech_relics'],
            clinic_ruin: ['medical_cache', 'survivor_beacon', 'acid_haze'],
            forest: ['quiet_scavenge', 'survivor_beacon', 'ambush_chokepoint'],
            ambush_zone: ['ambush_chokepoint', 'scrap_vein'],
            cold_bunker: ['tech_relics', 'acid_haze', 'survivor_beacon'],
        };
        const pool = biomeTraitPools[biome] || VALID_REGION_TRAIT_IDS;
        const primary = pool[seedHash % pool.length];
        out.push(primary);
        if (ring >= 2) {
            const second = pool[(seedHash + 1) % pool.length];
            if (
                second !== primary
                && !(second === 'quiet_scavenge' && primary === 'ambush_chokepoint')
                && !(second === 'ambush_chokepoint' && primary === 'quiet_scavenge')
            ) {
                out.push(second);
            }
        }
    }

    return out;
}

function buildDeterministicLootTable({ rawProposal, ring, biome, traitIds, seedHash }) {
    const cfg = RING_BUDGET_CONFIG[ring];
    const allowedSet = new Set(cfg.allowedResources);

    // 防作弊核心：完全忽略 AI 伪造的 lootTable 数值，仅提取合法的资源类型倾向作为 focus 提示
    const requestedResources = [];
    const addCandidate = (res) => {
        const norm = normalizeResourceKey(res);
        if (!allowedSet.has(norm)) return;
        if (!requestedResources.includes(norm)) requestedResources.push(norm);
    };

    if (Array.isArray(rawProposal?.focusResources)) {
        for (const r of rawProposal.focusResources) addCandidate(r);
    }
    // 兼容 AI 误把偏好写在 lootTable 键里：只读合法键名，彻底丢弃其数值
    if (rawProposal?.lootTable && typeof rawProposal.lootTable === 'object' && !Array.isArray(rawProposal.lootTable)) {
        for (const key of Object.keys(rawProposal.lootTable)) addCandidate(key);
    }

    // 特质强制倾向资源注入（仅限当前环允许的资源）
    if (traitIds.includes('medical_cache')) addCandidate('medicine');
    if (traitIds.includes('scrap_vein')) {
        addCandidate('scrap');
        if (ring >= 2) addCandidate('alloy');
    }
    if (traitIds.includes('acid_haze')) {
        if (ring >= 3) addCandidate('chemical');
        if (ring >= 2) addCandidate('component');
    }

    // 按群系默认资源与环级保底补齐至 2~maxResourceEntries 项
    const biomeDefaults = BIOME_DEFAULT_FOCUS[biome] || cfg.fallbackResources;
    for (const r of biomeDefaults) {
        if (requestedResources.length >= cfg.maxResourceEntries) break;
        addCandidate(r);
    }
    for (const r of cfg.fallbackResources) {
        if (requestedResources.length >= Math.min(3, cfg.maxResourceEntries)) break;
        addCandidate(r);
    }

    const pickedResources = requestedResources.slice(0, cfg.maxResourceEntries);

    // 汇总特质对各资源的倍率加成
    const multByResource = {};
    for (const tid of traitIds) {
        const mods = REGION_TRAITS[tid]?.modifiers?.lootMultByResource;
        if (!mods) continue;
        for (const [res, mult] of Object.entries(mods)) {
            multByResource[res] = (multByResource[res] || 1) * mult;
        }
    }

    const lootTable = {};
    pickedResources.forEach((res, idx) => {
        const rangeDef = cfg.lootRanges[res];
        if (!rangeDef) return;
        const [baseMin, baseMax] = rangeDef.base;
        const capMax = rangeDef.capMax;
        const mult = multByResource[res] || 1;
        // 首位主产资源微幅上浮（确定性，不超环级硬顶）
        const focusBonus = idx === 0 ? 1 : 0;

        let minVal = Math.round((baseMin + (focusBonus && baseMin === 0 ? 1 : 0)) * mult);
        let maxVal = Math.round((baseMax + (focusBonus ? 1 : 0)) * mult);

        // 保证燃料在 Ring 1 维持「少量燃料」定位
        if (ring === 1 && res === 'fuel') {
            minVal = clamp(minVal, 0, 1);
            maxVal = clamp(maxVal, 1, 2);
        }

        maxVal = clamp(Math.max(1, maxVal), 1, capMax);
        minVal = clamp(minVal, 0, maxVal);
        if (mult > 1 && minVal < 1) minVal = 1;
        if (minVal > maxVal) minVal = maxVal;

        lootTable[res] = [minVal, maxVal];
    });

    return lootTable;
}

function makeUniqueName(baseName, existingNamesSet, seedHash) {
    const clean = cleanText(baseName, 40) || '未名废土遗迹';
    if (!existingNamesSet.has(clean)) return clean;

    for (let i = 0; i < VARIANT_SECTOR_SUFFIXES.length; i += 1) {
        const suffix = VARIANT_SECTOR_SUFFIXES[(seedHash + i) % VARIANT_SECTOR_SUFFIXES.length];
        const candidate = cleanText(`${clean}·${suffix}`, 44);
        if (!existingNamesSet.has(candidate)) return candidate;
    }
    let n = 2;
    while (n < 999) {
        const candidate = cleanText(`${clean}#${n}`, 44);
        if (!existingNamesSet.has(candidate)) return candidate;
        n += 1;
    }
    return cleanText(`${clean}_${seedHash.toString(36).slice(0, 4)}`, 44);
}

function makeUniqueId(rawId, ring, name, existingIdsSet, seedHash) {
    const sanitized = String(rawId || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, 56);
    if (sanitized && !existingIdsSet.has(sanitized)) return sanitized;

    const baseHash = fnv1aHash(`${ring}|${name}|${seedHash}`).toString(36).slice(0, 7);
    let candidate = `reg_r${ring}_${baseHash}`;
    let seq = 2;
    while (existingIdsSet.has(candidate) && seq < 999) {
        candidate = `reg_r${ring}_${baseHash}_${seq}`;
        seq += 1;
    }
    return candidate.slice(0, 64);
}

/**
 * 将区域 traitIds 列表还原为完整特质定义（供 UI 展示与探索结算读取，不落入 ops 日志）
 * @param {string[]} traitIds
 */
export function getRegionTraitDefs(traitIds = []) {
    if (!Array.isArray(traitIds)) return [];
    const out = [];
    const seen = new Set();
    for (const raw of traitIds) {
        const tid = String(raw || '').trim().toLowerCase();
        if (!VALID_REGION_TRAIT_SET.has(tid) || seen.has(tid)) continue;
        seen.add(tid);
        const def = REGION_TRAITS[tid];
        out.push({
            ...def,
            modifiers: {
                ...def.modifiers,
                ...(def.modifiers.lootMultByResource
                    ? { lootMultByResource: { ...def.modifiers.lootMultByResource } }
                    : {}),
            },
        });
    }
    return out;
}

/**
 * 三环预算与防作弊区域编译器（纯函数）
 * 返回字段严格对齐 ops-schema.js 的 region-discover.region 白名单，绝不携带多余未声明字段。
 * @param {object} rawProposal AI 提案或程序化种子
 * @param {object} options { ring, era, seed, existingIds, existingNames, source, discoveredDay }
 */
export function compileDynamicRegion(rawProposal = {}, options = {}) {
    const proposal = (rawProposal && typeof rawProposal === 'object') ? rawProposal : {};
    const ring = normalizeRing(options.ring ?? proposal.ring, 1);
    const era = clampInt(options.era, 1, 4, Math.min(4, ring));
    const existingIds = toSet(options.existingIds);
    const existingNames = toSet(options.existingNames);
    const seedKey = `${options.seed ?? ''}|r${ring}|e${era}|${proposal.id ?? ''}|${proposal.name ?? ''}|${existingIds.size}|${existingNames.size}`;
    const seedHash = fnv1aHash(seedKey);

    const cfg = RING_BUDGET_CONFIG[ring];
    const biome = resolveBiome(proposal, ring, seedHash);
    const bgKey = REGION_BIOME_BG_MAP[biome];
    const danger = resolveDanger(proposal.danger, ring, seedHash);
    const defaultSlots = cfg.travelSlotsMin + (seedHash % (cfg.travelSlotsMax - cfg.travelSlotsMin + 1));
    const travelSlots = clampInt(proposal.travelSlots, cfg.travelSlotsMin, cfg.travelSlotsMax, defaultSlots);
    const traitIds = resolveTraitIds(proposal, biome, ring, seedHash);

    const lootTable = buildDeterministicLootTable({
        rawProposal: proposal,
        ring,
        biome,
        traitIds,
        seedHash,
    });

    // 遇人概率：严格按环基线 + 群系微调 + survivor_beacon 加成，并钳位在 [0.15, 0.72]
    const biomeSurvivorDelta = biome === 'urban_ruin'
        ? 0.04
        : (biome === 'clinic_ruin' ? 0.03 : (biome === 'ambush_zone' ? -0.05 : 0));
    const beaconDelta = traitIds.includes('survivor_beacon')
        ? REGION_TRAITS.survivor_beacon.modifiers.survivorChanceDelta
        : 0;
    const rawSurvivorChance = cfg.baseSurvivorChance + biomeSurvivorDelta + beaconDelta;
    const survivorChance = round2(clamp(rawSurvivorChance, 0.15, 0.72));

    const name = makeUniqueName(proposal.name || `${cfg.label}未知残迹`, existingNames, seedHash);
    const id = makeUniqueId(proposal.id, ring, name, existingIds, seedHash);
    const description = cleanText(
        proposal.description || `${cfg.label}一处尚未完全清查的废土区域，残垣断壁间仍留有可用物资与旧世痕迹。`,
        260,
    );
    const rumor = cleanText(
        proposal.rumor || '路过的拾荒者提到此处隐约有人类活动或旧世仓库的痕迹，值得派队查探。',
        180,
    );

    const rawLandmarks = Array.isArray(proposal.landmarks) ? proposal.landmarks : [];
    const landmarks = rawLandmarks
        .map((x) => cleanText(x, 40))
        .filter(Boolean)
        .slice(0, 4);
    if (landmarks.length === 0) {
        landmarks.push(`${name.slice(0, 12)}入口`, '残破储物间');
    }

    const factionPresence = cleanText(
        proposal.factionPresence || (ring === 1 ? '零散拾荒者' : (ring === 2 ? '未知废土小队' : '禁区高危威胁')),
        48,
    );
    const source = (options.source ?? proposal.source) === 'ai' ? 'ai' : 'procedural';
    const discoveredDay = clampInt(options.discoveredDay ?? proposal.discoveredDay, 1, 9999, 1);

    return {
        id,
        name,
        ring,
        biome,
        bgKey,
        danger,
        travelSlots,
        description,
        rumor,
        landmarks,
        factionPresence,
        traitIds,
        lootTable,
        survivorChance,
        source,
        discoveredDay,
    };
}

/**
 * 18+ 离线废土区域种子确定性去重抽取器
 * @param {object} options { ring, seed, existingIds, existingNames }
 */
export function pickProceduralRegionSeed({ ring = 1, seed = '', existingIds = [], existingNames = [] } = {}) {
    const targetRing = normalizeRing(ring, 1);
    const idSet = toSet(existingIds);
    const nameSet = toSet(existingNames);

    const ringSeeds = PROCEDURAL_REGION_SEEDS.filter((s) => s.ring === targetRing);
    const unused = ringSeeds.filter((s) => !idSet.has(s.id) && !nameSet.has(s.name));

    const h = fnv1aHash(`pick|${seed}|r${targetRing}|ids:${idSet.size}|names:${nameSet.size}`);
    if (unused.length > 0) {
        const picked = unused[h % unused.length];
        return {
            ...picked,
            landmarks: [...picked.landmarks],
            traitIds: [...picked.traitIds],
            focusResources: [...picked.focusResources],
            source: 'procedural',
        };
    }

    // 若当前环全部基础种子均已探索，基于种子库确定性派生新扇区变体，保证离线无限扩展且不重名
    const base = ringSeeds[h % ringSeeds.length];
    const variantName = makeUniqueName(base.name, nameSet, h);
    const variantId = makeUniqueId('', targetRing, variantName, idSet, h);
    return {
        ...base,
        id: variantId,
        name: variantName,
        landmarks: [...base.landmarks],
        traitIds: [...base.traitIds],
        focusResources: [...base.focusResources],
        source: 'procedural',
    };
}

/**
 * 初始营地 7 大 2.5D 双态地形匹配与编译器
 * 对接 camp-panel-icons.js 现有 7 套 Oil + Desk 双态底图。
 * 返回字段严格对齐 ops-schema.js 的 camp-establish.terrain 白名单，绝不携带多余未声明字段。
 * @param {string|object} rawInput 据点名、地貌描述或 AI 结构化地形提议
 * @param {object} options { seed }
 */
export function compileInitialCampTerrain(rawInput = '', { seed = '' } = {}) {
    void seed;
    const inputObj = (rawInput && typeof rawInput === 'object')
        ? rawInput
        : { terrainDesc: String(rawInput ?? '') };

    let resolvedId = '';
    const explicitRaw = String(inputObj.terrainId || inputObj.biome || '').trim().toLowerCase();
    const mappedExplicit = TERRAIN_ID_ALIASES[explicitRaw] || explicitRaw;
    if (VALID_CAMP_TERRAIN_SET.has(mappedExplicit)) {
        resolvedId = mappedExplicit;
    }

    const searchText = [
        inputObj.terrainId,
        inputObj.biome,
        inputObj.campName,
        inputObj.name,
        inputObj.terrainDesc,
        inputObj.description,
        inputObj.summary,
        inputObj.storyExcerpt,
        ...(Array.isArray(inputObj.features) ? inputObj.features : []),
    ].filter(Boolean).join(' ').toLowerCase();

    if (!resolvedId && searchText.trim()) {
        let bestId = '';
        let bestScore = 0;

        for (const id of VALID_CAMP_TERRAIN_IDS) {
            const def = CAMP_TERRAIN_CATALOG[id];
            let score = 0;
            if (searchText.includes(def.name.toLowerCase())) {
                score += 24;
            }
            for (const kw of def.keywords) {
                const lowerKw = kw.toLowerCase();
                if (searchText.includes(lowerKw)) {
                    // 长关键词权重显著高于单字，避免「旧砖窖」被泛词误抢
                    score += lowerKw.length >= 3 ? lowerKw.length * 4 : (lowerKw.length === 2 ? 6 : 2);
                }
            }
            if (score > bestScore) {
                bestScore = score;
                bestId = id;
            }
        }

        if (bestScore > 0 && bestId) {
            resolvedId = bestId;
        }
    }

    if (!resolvedId) {
        resolvedId = 'brick_kiln';
    }

    const def = CAMP_TERRAIN_CATALOG[resolvedId] || CAMP_TERRAIN_CATALOG.brick_kiln;
    const customSummary = cleanText(inputObj.summary || '', 180);
    const extraFeatures = Array.isArray(inputObj.features)
        ? inputObj.features.map((f) => cleanText(f, 24)).filter(Boolean).slice(0, 2)
        : [];
    const traits = [...def.traits];
    for (const feat of extraFeatures) {
        if (!traits.includes(feat) && traits.length < 4) {
            traits.push(feat);
        }
    }

    return {
        terrainId: def.terrainId,
        name: def.name,
        oilArtKey: def.oilArtKey,
        deskArtKey: def.deskArtKey,
        traits,
        bonuses: { ...def.bonuses },
        summary: customSummary.length >= 10 ? customSummary : def.summary,
    };
}
