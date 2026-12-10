// 生存版预置废土场景背景图库与关键词自动匹配器：
// 提前生成并随包分发的 8 张 16:9 废土场景 WebP 背景图，按 [igs-scene:场景名|时间|天气]、地名关键词与昼夜/寒流自动选入；
// 在 build-survival.js 中通过 SURVIVAL_BG_ASSET_RE 将 ../../assets/survival-bg/*.webp 改写为 ./survival-bg/*.webp，
// 运行时经 new URL('./survival-bg/*.webp', import.meta.url).href 与立绘素材保持 100% 一致的基地址解析。

export const SURVIVAL_BG_ASSETS = Object.freeze({
    ash_highway: new URL('../../assets/survival-bg/bg-ash-highway.webp', import.meta.url).href,
    brick_kiln_camp: new URL('../../assets/survival-bg/bg-brick-kiln-camp.webp', import.meta.url).href,
    ruined_supermarket: new URL('../../assets/survival-bg/bg-ruined-supermarket.webp', import.meta.url).href,
    abandoned_clinic: new URL('../../assets/survival-bg/bg-abandoned-clinic.webp', import.meta.url).href,
    rusted_outpost: new URL('../../assets/survival-bg/bg-rusted-outpost.webp', import.meta.url).href,
    cold_night_shelter: new URL('../../assets/survival-bg/bg-cold-night-shelter.webp', import.meta.url).href,
    forest_ruins: new URL('../../assets/survival-bg/bg-forest-ruins.webp', import.meta.url).href,
    raider_ambush: new URL('../../assets/survival-bg/bg-raider-ambush.webp', import.meta.url).href,
});

export const SURVIVAL_BG_CATALOG = Object.freeze([
    Object.freeze({
        id: 'ash_highway',
        sceneName: '旧国道废墟',
        url: SURVIVAL_BG_ASSETS.ash_highway,
        keywords: ['旧国道', '国道', '公路', '铁皮棚', '荒原', '废墟', '郊外', '路边', '路口', '涵洞', '断桥', '路基', '轿车', '灰烬'],
    }),
    Object.freeze({
        id: 'brick_kiln_camp',
        sceneName: '旧砖窖避难所',
        url: SURVIVAL_BG_ASSETS.brick_kiln_camp,
        keywords: ['砖窑', '砖窖', '避难所', '据点', '营地', '营火', '篝火', '火塘', '内环', '外环', '工棚', '棚屋', '围墙', '居所', '木屋', '窑口', '窑膛', '扎营'],
    }),
    Object.freeze({
        id: 'ruined_supermarket',
        sceneName: '废弃超市',
        url: SURVIVAL_BG_ASSETS.ruined_supermarket,
        keywords: ['超市', '便利店', '商店', '货架', '商场', '百货', '街角', '城镇', '集市', '粮店', '储藏室', '仓库', '民房', '住宅', '店铺'],
    }),
    Object.freeze({
        id: 'abandoned_clinic',
        sceneName: '废墟社区诊所',
        url: SURVIVAL_BG_ASSETS.abandoned_clinic,
        keywords: ['诊所', '医院', '卫生站', '药房', '医务室', '门诊', '病房', '医疗', '急救', '药柜', '实验室'],
    }),
    Object.freeze({
        id: 'rusted_outpost',
        sceneName: '红砖五金厂',
        url: SURVIVAL_BG_ASSETS.rusted_outpost,
        keywords: ['五金厂', '工厂', '哨站', '检查站', '修理厂', '工坊', '电站', '发电', '水泵', '站台', '工业', '废铁', '车间', '钢架', '仓库区'],
    }),
    Object.freeze({
        id: 'cold_night_shelter',
        sceneName: '寒夜避难所',
        url: SURVIVAL_BG_ASSETS.cold_night_shelter,
        keywords: ['寒夜', '雪夜', '暴雪', '寒流', '风雪', '冰霜', '暴风雪', '严寒', '冬夜'],
        nightWeatherBoost: true,
    }),
    Object.freeze({
        id: 'forest_ruins',
        sceneName: '枯林水井谷',
        url: SURVIVAL_BG_ASSETS.forest_ruins,
        keywords: ['林场', '枯林', '树林', '森林', '河谷', '水井', '集水井', '浅井', '溪流', '水坑', '水源', '菜圃', '农田', '山坡', '湿地', '荒野', '灌木'],
    }),
    Object.freeze({
        id: 'raider_ambush',
        sceneName: '铁锈帮封锁线',
        url: SURVIVAL_BG_ASSETS.raider_ambush,
        keywords: ['铁锈帮', '掠夺', '袭击', '伏击', '封锁', '路障', '交火', '敌营', '匪徒', '强盗', '灰狗', '战斗', '突袭', '火拼', '冲突', '高架下货运站', '货运站', '高架', 'depot'],
    }),
]);

export const SURVIVAL_SCENE_NAMES = Object.freeze(SURVIVAL_BG_CATALOG.map((item) => item.sceneName));

const NIGHT_WORDS_RE = /深夜|夜里|夜晚|晚上|午夜|黑夜|入夜|寒夜|雪夜/;
const COLD_WEATHER_RE = /暴雪|风雪|寒流|下雪|大雪|冰雹|雪雾|严寒/;

export function matchSurvivalBackground(sceneState = {}, opts = {}) {
    const sceneText = String(sceneState?.scene || '').trim();
    const timeText = String(sceneState?.time || '').trim();
    const weatherText = String(sceneState?.weather || '').trim();
    const fallbackText = String(opts?.fallbackText || '').trim();
    const combined = `${sceneText} ${weatherText} ${timeText}`.trim();

    let bestItem = null;
    let bestScore = 0;

    for (const item of SURVIVAL_BG_CATALOG) {
        let score = 0;
        if (sceneText && (sceneText === item.sceneName || sceneText.includes(item.sceneName) || item.sceneName.includes(sceneText))) {
            score += 12;
        }
        for (const kw of item.keywords) {
            if (sceneText && sceneText.includes(kw)) score += 6;
            else if (combined && combined.includes(kw)) score += 4;
            else if (fallbackText && fallbackText.includes(kw)) score += 2;
        }
        if (item.nightWeatherBoost && NIGHT_WORDS_RE.test(`${timeText} ${sceneText}`) && COLD_WEATHER_RE.test(`${weatherText} ${sceneText}`)) {
            score += 20;
        } else if (item.nightWeatherBoost && (COLD_WEATHER_RE.test(weatherText) || NIGHT_WORDS_RE.test(timeText))) {
            score += 4;
        }
        if (score > bestScore) {
            bestScore = score;
            bestItem = item;
        }
    }

    if (!bestItem) {
        if (NIGHT_WORDS_RE.test(timeText) || COLD_WEATHER_RE.test(weatherText)) {
            bestItem = SURVIVAL_BG_CATALOG.find((x) => x.id === 'cold_night_shelter') || SURVIVAL_BG_CATALOG[0];
        } else if (opts?.campEstablished === true) {
            bestItem = SURVIVAL_BG_CATALOG.find((x) => x.id === 'brick_kiln_camp') || SURVIVAL_BG_CATALOG[0];
        } else {
            bestItem = SURVIVAL_BG_CATALOG[0];
        }
    }

    return {
        id: bestItem.id,
        sceneName: bestItem.sceneName,
        url: bestItem.url,
        score: bestScore,
        source: bestScore > 0 ? 'survival-preset-bg-matched' : 'survival-preset-bg-default',
    };
}
