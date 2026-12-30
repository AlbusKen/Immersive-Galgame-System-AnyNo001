// 营地面板 2.5D/3D 等距模型与游戏美术素材表（WebP 厚涂、3D 预渲染等距模型与冷枪铁界面纹理，零 SVG 简笔画）。
// 构建期由 build-survival.js 自动同步 app/assets/survival-camp/*.webp 至 app/dist/survival-camp/ 并改写相对路径。

import { CAMP_TERRAIN_CATALOG } from '../../survival/region-compiler.js';

const CAMP_ART_FILES = Object.freeze({
    // 2.5D 等距废土营地电影级厚涂底图（16:9 宽视角：昼昏主图 + 夜火光追调色图 + 7 大地形双态底图）
    isoTerrain: new URL('../../../assets/survival-camp/iso-terrain.webp', import.meta.url).href,
    isoTerrainNight: new URL('../../../assets/survival-camp/iso-terrain-night.webp', import.meta.url).href,
    zoneFarmOil: new URL('../../../assets/survival-camp/zone-farm-oil.webp', import.meta.url).href,
    zoneFarmDesk: new URL('../../../assets/survival-camp/zone-farm-desk.webp', import.meta.url).href,
    zoneGateOil: new URL('../../../assets/survival-camp/zone-gate-oil.webp', import.meta.url).href,
    zoneGateDesk: new URL('../../../assets/survival-camp/zone-gate-desk.webp', import.meta.url).href,
    zoneWallOil: new URL('../../../assets/survival-camp/zone-wall-oil.webp', import.meta.url).href,
    zoneWallDesk: new URL('../../../assets/survival-camp/zone-wall-desk.webp', import.meta.url).href,
    zoneScrapyardOil: new URL('../../../assets/survival-camp/zone-scrapyard-oil.webp', import.meta.url).href,
    zoneScrapyardDesk: new URL('../../../assets/survival-camp/zone-scrapyard-desk.webp', import.meta.url).href,
    zoneRiverOil: new URL('../../../assets/survival-camp/zone-river-oil.webp', import.meta.url).href,
    zoneRiverDesk: new URL('../../../assets/survival-camp/zone-river-desk.webp', import.meta.url).href,
    zoneSubstationOil: new URL('../../../assets/survival-camp/zone-substation-oil.webp', import.meta.url).href,
    zoneSubstationDesk: new URL('../../../assets/survival-camp/zone-substation-desk.webp', import.meta.url).href,
    terrain: new URL('../../../assets/survival-camp/terrain-map.webp', import.meta.url).href,

    // 定制 UI 质感与主视觉栅格素材（冷灰厚涂油画画布/笔触材质 / 冷枪铁底纹 / 地堡立绘影棚背板 / 宽屏废土主视觉 / 探索罗盘徽标）
    uiOilCanvasDark: new URL('../../../assets/survival-camp/ui-oil-canvas-dark.webp', import.meta.url).href,
    uiOilSurfaceCard: new URL('../../../assets/survival-camp/ui-oil-surface-card.webp', import.meta.url).href,
    uiOilBrushLight: new URL('../../../assets/survival-camp/ui-oil-brush-light.webp', import.meta.url).href,
    uiTexGunmetal: new URL('../../../assets/survival-camp/ui-tex-gunmetal.webp', import.meta.url).href,
    uiPortraitBackdrop: new URL('../../../assets/survival-camp/ui-portrait-backdrop.webp', import.meta.url).href,
    uiPbrPedestal: new URL('../../../assets/survival-camp/ui-pbr-pedestal-stage.webp', import.meta.url).href,
    uiWelcomeHero: new URL('../../../assets/survival-camp/ui-welcome-hero.webp', import.meta.url).href,
    uiIconExpedition: new URL('../../../assets/survival-camp/ui-icon-expedition.webp', import.meta.url).href,

    // 探索目的地与开局场景实景原画（由 build-survival.js 自动同步 app/assets/survival-bg/*.webp）
    bgBrickKiln: new URL('../../../assets/survival-bg/bg-brick-kiln-camp.webp', import.meta.url).href,
    bgAshHighway: new URL('../../../assets/survival-bg/bg-ash-highway.webp', import.meta.url).href,
    bgRustedOutpost: new URL('../../../assets/survival-bg/bg-rusted-outpost.webp', import.meta.url).href,
    bgClinic: new URL('../../../assets/survival-bg/bg-abandoned-clinic.webp', import.meta.url).href,
    bgSupermarket: new URL('../../../assets/survival-bg/bg-ruined-supermarket.webp', import.meta.url).href,
    bgRaiderAmbush: new URL('../../../assets/survival-bg/bg-raider-ambush.webp', import.meta.url).href,
    bgForestRuins: new URL('../../../assets/survival-bg/bg-forest-ruins.webp', import.meta.url).href,
    bgColdNight: new URL('../../../assets/survival-bg/bg-cold-night-shelter.webp', import.meta.url).href,
    spireRoomScavenge: new URL('../../../assets/survival-bg/spire-room-scavenge.webp', import.meta.url).href,
    spireRoomRest: new URL('../../../assets/survival-bg/spire-room-rest.webp', import.meta.url).href,
    spireRoomMerchant: new URL('../../../assets/survival-bg/spire-room-merchant.webp', import.meta.url).href,
    spireRoomScout: new URL('../../../assets/survival-bg/spire-room-scout.webp', import.meta.url).href,
    spireRoomEvent: new URL('../../../assets/survival-bg/spire-room-event.webp', import.meta.url).href,
    spireMapUrbanRuin: new URL('../../../assets/survival-bg/spire-map-urban_ruin.webp', import.meta.url).href,
    spireMapClinicRuin: new URL('../../../assets/survival-bg/spire-map-clinic_ruin.webp', import.meta.url).href,
    spireMapIndustrial: new URL('../../../assets/survival-bg/spire-map-industrial.webp', import.meta.url).href,
    spireMapHighway: new URL('../../../assets/survival-bg/spire-map-highway.webp', import.meta.url).href,
    spireMapForest: new URL('../../../assets/survival-bg/spire-map-forest.webp', import.meta.url).href,
    spireMapColdBunker: new URL('../../../assets/survival-bg/spire-map-cold_bunker.webp', import.meta.url).href,
    evtAcidRain: new URL('../../../assets/survival-bg/evt-acid-rain.webp', import.meta.url).href,
    evtZombieDefense: new URL('../../../assets/survival-bg/evt-zombie-defense.webp', import.meta.url).href,
    evtBeastHunt: new URL('../../../assets/survival-bg/evt-beast-hunt.webp', import.meta.url).href,
    emotionDeathFarewell: new URL('../../../assets/survival-bg/emotion-death-farewell.webp', import.meta.url).href,
    emotionGameOverShortage: new URL('../../../assets/survival-bg/emotion-gameover-shortage.webp', import.meta.url).href,
    emotionGameOverBurnout: new URL('../../../assets/survival-bg/emotion-gameover-burnout.webp', import.meta.url).href,

    // 事件与探险结果弹窗专属头图（17 张 16:9 厚涂油画，由 build-survival.js 自动同步 app/assets/survival-bg/*.webp）
    outcomeCampGeneral: new URL('../../../assets/survival-bg/outcome-camp-general.webp', import.meta.url).href,
    outcomeStrangerVisitor: new URL('../../../assets/survival-bg/outcome-stranger-visitor.webp', import.meta.url).href,
    outcomeAcidRain: new URL('../../../assets/survival-bg/outcome-acid-rain.webp', import.meta.url).href,
    outcomeHordeDefense: new URL('../../../assets/survival-bg/outcome-horde-defense.webp', import.meta.url).href,
    outcomeBeastNightRaid: new URL('../../../assets/survival-bg/outcome-beast-night-raid.webp', import.meta.url).href,
    outcomeColdSnap: new URL('../../../assets/survival-bg/outcome-cold-snap.webp', import.meta.url).href,
    outcomeRaidClash: new URL('../../../assets/survival-bg/outcome-raid-clash.webp', import.meta.url).href,
    outcomeMedicalCare: new URL('../../../assets/survival-bg/outcome-medical-care.webp', import.meta.url).href,
    outcomeWaterFarm: new URL('../../../assets/survival-bg/outcome-water-farm.webp', import.meta.url).href,
    outcomeSupplyTheft: new URL('../../../assets/survival-bg/outcome-supply-theft.webp', import.meta.url).href,
    outcomeWorkshopCollapse: new URL('../../../assets/survival-bg/outcome-workshop-collapse.webp', import.meta.url).href,
    outcomeCampDispute: new URL('../../../assets/survival-bg/outcome-camp-dispute.webp', import.meta.url).href,
    outcomeExpeditionHaul: new URL('../../../assets/survival-bg/outcome-expedition-haul.webp', import.meta.url).href,
    outcomeExpeditionRetreat: new URL('../../../assets/survival-bg/outcome-expedition-retreat.webp', import.meta.url).href,
    outcomeExpeditionCombat: new URL('../../../assets/survival-bg/outcome-expedition-combat.webp', import.meta.url).href,
    outcomeExpeditionRecruit: new URL('../../../assets/survival-bg/outcome-expedition-recruit.webp', import.meta.url).href,
    outcomeExpeditionScavenge: new URL('../../../assets/survival-bg/outcome-expedition-scavenge.webp', import.meta.url).href,

    // 3D 等距建筑模型（Lv.1 基础版 + Lv.2 升级版 + 施工脚手架 + 封锁地块）
    isoHearthLv1: new URL('../../../assets/survival-camp/iso-hearth-lv1.webp', import.meta.url).href,
    isoHearthLv2: new URL('../../../assets/survival-camp/iso-hearth-lv2.webp', import.meta.url).href,
    isoTentLv1: new URL('../../../assets/survival-camp/iso-tent-lv1.webp', import.meta.url).href,
    isoTentLv2: new URL('../../../assets/survival-camp/iso-tent-lv2.webp', import.meta.url).href,
    isoWellLv1: new URL('../../../assets/survival-camp/iso-well-lv1.webp', import.meta.url).href,
    isoWellLv2: new URL('../../../assets/survival-camp/iso-well-lv2.webp', import.meta.url).href,
    isoGardenLv1: new URL('../../../assets/survival-camp/iso-garden-lv1.webp', import.meta.url).href,
    isoGardenLv2: new URL('../../../assets/survival-camp/iso-garden-lv2.webp', import.meta.url).href,
    isoSalvageLv1: new URL('../../../assets/survival-camp/iso-salvage-lv1.webp', import.meta.url).href,
    isoSalvageLv2: new URL('../../../assets/survival-camp/iso-salvage-lv2.webp', import.meta.url).href,
    isoMedicalLv1: new URL('../../../assets/survival-camp/iso-medical-lv1.webp', import.meta.url).href,
    isoMedicalLv2: new URL('../../../assets/survival-camp/iso-medical-lv2.webp', import.meta.url).href,
    isoWallLv1: new URL('../../../assets/survival-camp/iso-wall-lv1.webp', import.meta.url).href,
    isoWallLv2: new URL('../../../assets/survival-camp/iso-wall-lv2.webp', import.meta.url).href,
    isoWatchtowerLv1: new URL('../../../assets/survival-camp/iso-watchtower-lv1.webp', import.meta.url).href,
    isoWatchtowerLv2: new URL('../../../assets/survival-camp/iso-watchtower-lv2.webp', import.meta.url).href,
    isoWorkshopLv1: new URL('../../../assets/survival-camp/iso-workshop-lv1.webp', import.meta.url).href,
    isoWorkshopLv2: new URL('../../../assets/survival-camp/iso-workshop-lv2.webp', import.meta.url).href,
    isoConstruction: new URL('../../../assets/survival-camp/iso-construction.webp', import.meta.url).href,
    isoLockedPad: new URL('../../../assets/survival-camp/iso-locked-pad.webp', import.meta.url).href,

    // 方案 3 融合态：营长指挥桌手绘牛皮纸布防图 + 正片叠底（multiply）炭笔建筑草图
    deskMapBg: new URL('../../../assets/survival-camp/desk-map-bg.webp', import.meta.url).href,
    regionSurveyMap: new URL('../../../assets/survival-camp/region-survey-map.webp', import.meta.url).href,
    regionSurveyRiverbank: new URL('../../../assets/survival-camp/region-survey-riverbank.webp', import.meta.url).href,
    regionSurveyFarmland: new URL('../../../assets/survival-camp/region-survey-farmland.webp', import.meta.url).href,
    regionSurveyScrapyard: new URL('../../../assets/survival-camp/region-survey-scrapyard.webp', import.meta.url).href,
    regionSurveyHighwayGate: new URL('../../../assets/survival-camp/region-survey-highway_gate.webp', import.meta.url).href,
    regionSurveyFortressWall: new URL('../../../assets/survival-camp/region-survey-fortress_wall.webp', import.meta.url).href,
    regionSurveySubstation: new URL('../../../assets/survival-camp/region-survey-substation.webp', import.meta.url).href,
    deskSketchHearth: new URL('../../../assets/survival-camp/desk-sketch-hearth.webp', import.meta.url).href,
    deskSketchTent: new URL('../../../assets/survival-camp/desk-sketch-tent.webp', import.meta.url).href,
    deskSketchWell: new URL('../../../assets/survival-camp/desk-sketch-well.webp', import.meta.url).href,
    deskSketchGarden: new URL('../../../assets/survival-camp/desk-sketch-garden.webp', import.meta.url).href,
    deskSketchSalvage: new URL('../../../assets/survival-camp/desk-sketch-salvage.webp', import.meta.url).href,
    deskSketchMedical: new URL('../../../assets/survival-camp/desk-sketch-medical.webp', import.meta.url).href,
    deskSketchWorkshop: new URL('../../../assets/survival-camp/desk-sketch-workshop.webp', import.meta.url).href,
    deskSketchWall: new URL('../../../assets/survival-camp/desk-sketch-wall.webp', import.meta.url).href,
    deskSketchWatchtower: new URL('../../../assets/survival-camp/desk-sketch-watchtower.webp', import.meta.url).href,
    deskSketchConstruction: new URL('../../../assets/survival-camp/desk-sketch-construction.webp', import.meta.url).href,
    deskSketchPen: new URL('../../../assets/survival-camp/desk-sketch-pen.webp', import.meta.url).href,

    // 末世农牧种养专属 45° 厚涂油画透明立牌（空畦 / 生长菜畦 / 防酸棚布菜畦 / 空畜栏 / 棚鸡 / 灰兔 / 荒原山羊）
    hsCropEmpty: new URL('../../../assets/survival-camp/hs-crop-empty.webp', import.meta.url).href,
    hsCropGrowing: new URL('../../../assets/survival-camp/hs-crop-growing.webp', import.meta.url).href,
    hsCropTarp: new URL('../../../assets/survival-camp/hs-crop-tarp.webp', import.meta.url).href,
    hsPenEmpty: new URL('../../../assets/survival-camp/hs-pen-empty.webp', import.meta.url).href,
    hsPenChicken: new URL('../../../assets/survival-camp/hs-pen-chicken.webp', import.meta.url).href,
    hsPenRabbit: new URL('../../../assets/survival-camp/hs-pen-rabbit.webp', import.meta.url).href,
    hsPenGoat: new URL('../../../assets/survival-camp/hs-pen-goat.webp', import.meta.url).href,

    // 旧版建筑缩略图保留兜底兼容
    core: new URL('../../../assets/survival-camp/b-core.webp', import.meta.url).href,
    shelter: new URL('../../../assets/survival-camp/b-shelter.webp', import.meta.url).href,
    well: new URL('../../../assets/survival-camp/b-well.webp', import.meta.url).href,
    garden: new URL('../../../assets/survival-camp/b-garden.webp', import.meta.url).href,
    medical: new URL('../../../assets/survival-camp/b-medical.webp', import.meta.url).href,
    wall: new URL('../../../assets/survival-camp/b-wall.webp', import.meta.url).href,
    defense: new URL('../../../assets/survival-camp/b-defense.webp', import.meta.url).href,
    facility: new URL('../../../assets/survival-camp/b-facility.webp', import.meta.url).href,

    // 资源道具图标
    food: new URL('../../../assets/survival-camp/res-food.webp', import.meta.url).href,
    water: new URL('../../../assets/survival-camp/res-water.webp', import.meta.url).href,
    wood: new URL('../../../assets/survival-camp/res-wood.webp', import.meta.url).href,
    scrap: new URL('../../../assets/survival-camp/res-scrap.webp', import.meta.url).href,
    medicine: new URL('../../../assets/survival-camp/res-medicine.webp', import.meta.url).href,
    power: new URL('../../../assets/survival-camp/res-power.webp', import.meta.url).href,

    // 随身背包道具，与营地大宗资源图标分开查询
    bagRation: new URL('../../../assets/survival-camp/bag-ration.webp', import.meta.url).href,
    bagBandage: new URL('../../../assets/survival-camp/bag-bandage.webp', import.meta.url).href,
    bagAntibiotic: new URL('../../../assets/survival-camp/bag-antibiotic.webp', import.meta.url).href,
    bagFlashbang: new URL('../../../assets/survival-camp/bag-flashbang.webp', import.meta.url).href,
    bagStim: new URL('../../../assets/survival-camp/bag-stim.webp', import.meta.url).href,
    bagPurifier: new URL('../../../assets/survival-camp/bag-purifier.webp', import.meta.url).href,

    // HUD 指标与地块状态
    morale: new URL('../../../assets/survival-camp/ui-morale.webp', import.meta.url).href,
    shield: new URL('../../../assets/survival-camp/ui-defense.webp', import.meta.url).href,
    bed: new URL('../../../assets/survival-camp/ui-beds.webp', import.meta.url).href,
    empty: new URL('../../../assets/survival-camp/tile-empty.webp', import.meta.url).href,
    lock: new URL('../../../assets/survival-camp/tile-locked.webp', import.meta.url).href,
    hammer: new URL('../../../assets/survival-camp/ui-build.webp', import.meta.url).href,
    people: new URL('../../../assets/survival-camp/ui-worker.webp', import.meta.url).href,
});

function escapeAttr(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function getTerrainMapUrl() {
    return CAMP_ART_FILES.isoTerrain;
}

export function getIsoTerrainUrl(timePhase = 'dusk') {
    if (timePhase === 'night') return CAMP_ART_FILES.isoTerrainNight;
    return CAMP_ART_FILES.isoTerrain;
}

export function getConstructionIsoUrl() {
    return CAMP_ART_FILES.isoConstruction;
}

export function getLockedPadIsoUrl() {
    return CAMP_ART_FILES.isoLockedPad;
}

export function getUiMetalTexUrl() {
    return CAMP_ART_FILES.uiTexGunmetal;
}

export function getUiOilCanvasDarkUrl() {
    return CAMP_ART_FILES.uiOilCanvasDark;
}

export function getUiOilSurfaceCardUrl() {
    return CAMP_ART_FILES.uiOilSurfaceCard;
}

export function getUiOilBrushLightUrl() {
    return CAMP_ART_FILES.uiOilBrushLight;
}

export function getShelterCrestUrl() {
    return SHELTER_CREST_URL;
}

export function getPortraitBackdropUrl() {
    return CAMP_ART_FILES.uiPortraitBackdrop;
}

export function getPbrPedestalUrl() {
    return CAMP_ART_FILES.uiPbrPedestal;
}

export function getWelcomeHeroUrl() {
    return CAMP_ART_FILES.uiWelcomeHero;
}

export function getExpeditionIconUrl() {
    return CAMP_ART_FILES.uiIconExpedition;
}

export function getDestinationBgSpec(destId = '', destName = '') {
    const key = `${String(destId || '')} ${String(destName || '')}`.toLowerCase();
    if (key.includes('clinic') || key.includes('诊所') || key.includes('医院') || key.includes('药')) {
        return { url: CAMP_ART_FILES.bgClinic, focalPos: '52% 62%' };
    }
    if (key.includes('gas') || key.includes('highway') || key.includes('加油') || key.includes('国道')) {
        return { url: CAMP_ART_FILES.bgAshHighway, focalPos: '54% 56%' };
    }
    if (key.includes('hardware') || key.includes('五金') || key.includes('机电') || key.includes('厂') || key.includes('车场')) {
        return { url: CAMP_ART_FILES.bgRustedOutpost, focalPos: '50% 56%' };
    }
    if (key.includes('market') || key.includes('超市') || key.includes('商场')) {
        return { url: CAMP_ART_FILES.bgSupermarket, focalPos: '46% 62%' };
    }
    if (key.includes('depot') || key.includes('freight') || key.includes('高架') || key.includes('货运')) {
        return { url: CAMP_ART_FILES.bgRaiderAmbush, focalPos: '56% 64%' };
    }
    if (key.includes('outpost') || key.includes('哨站')) {
        return { url: CAMP_ART_FILES.bgRustedOutpost, focalPos: '50% 54%' };
    }
    if (key.includes('tower') || key.includes('signal') || key.includes('铁塔') || key.includes('信号') || key.includes('北坡')) {
        return { url: CAMP_ART_FILES.bgForestRuins, focalPos: '50% 58%' };
    }
    if (key.includes('forest') || key.includes('林') || key.includes('水')) {
        return { url: CAMP_ART_FILES.bgForestRuins, focalPos: '50% 58%' };
    }
    if (key.includes('cold_bunker') || key.includes('bgcoldnight') || key.includes('cold_night')) {
        return { url: CAMP_ART_FILES.bgColdNight, focalPos: '56% 54%' };
    }
    return { url: CAMP_ART_FILES.bgRustedOutpost, focalPos: '50% 54%' };
}

export function getDestinationBgUrl(destId = '', destName = '') {
    return getDestinationBgSpec(destId, destName).url;
}

export function getOutcomeIllustrationSpec({ kind = 'event', archetype = '', title = '' } = {}) {
    const k = String(kind || 'event').toLowerCase();
    const arch = String(archetype || '').toLowerCase();
    const text = String(title || '').toLowerCase();
    const isExpedition = k === 'expedition' || arch.startsWith('expedition');

    // 同伴语义不能被陌生人 archetype 或正文中的来访/求助等关键词覆盖。
    if ([k, arch].some((category) => ['visit', 'npc_visit', 'companion', 'companion_visit'].includes(category))) {
        return { url: CAMP_ART_FILES.outcomeCampGeneral, focalPos: '50% 60%' };
    }

    // 第一层：明确的 archetype 优先于 kind；通用 event/threat 等封套不是题材分类。
    for (const category of [arch, k]) {
        switch (category) {
            case 'acid_rain':
                return { url: CAMP_ART_FILES.outcomeAcidRain, focalPos: '50% 60%' };
            case 'zombie_horde':
                return { url: CAMP_ART_FILES.outcomeHordeDefense, focalPos: '50% 60%' };
            case 'mutant_beasts':
            case 'mutant_beast':
                return { url: CAMP_ART_FILES.outcomeBeastNightRaid, focalPos: '50% 60%' };
            case 'deep_freeze':
                // 保留寒潮图的暗色标题带焦点，不与普通冻伤/冷水等叙事混用。
                return { url: CAMP_ART_FILES.outcomeColdSnap, focalPos: '50% 75%' };
            case 'raider_ambush':
            case 'raid':
                return { url: CAMP_ART_FILES.outcomeRaidClash, focalPos: '50% 60%' };
            case 'medical_care':
                return { url: CAMP_ART_FILES.outcomeMedicalCare, focalPos: '50% 60%' };
            case 'water_farm':
                return { url: CAMP_ART_FILES.outcomeWaterFarm, focalPos: '50% 60%' };
            case 'supply_theft':
                return { url: CAMP_ART_FILES.outcomeSupplyTheft, focalPos: '50% 60%' };
            case 'workshop_collapse':
            case 'camp_hazard':
                return { url: CAMP_ART_FILES.outcomeWorkshopCollapse, focalPos: '50% 60%' };
            case 'camp_dispute':
            case 'incident':
                return { url: CAMP_ART_FILES.outcomeCampDispute, focalPos: '50% 60%' };
            case 'stranger_visitor':
            case 'visitor':
            case 'stranger':
                return { url: CAMP_ART_FILES.outcomeStrangerVisitor, focalPos: '50% 60%' };
            case 'camp_general':
                return { url: CAMP_ART_FILES.outcomeCampGeneral, focalPos: '50% 60%' };
            case 'retreat':
            case 'retreated':
            case 'failed':
                if (!isExpedition) break;
            case 'expedition_retreat':
                return { url: CAMP_ART_FILES.outcomeExpeditionRetreat, focalPos: '50% 60%' };
            case 'combat':
            case 'battle':
            case 'ambush':
                if (!isExpedition) break;
            case 'expedition_combat':
                return { url: CAMP_ART_FILES.outcomeExpeditionCombat, focalPos: '50% 60%' };
            case 'recruit':
            case 'survivor':
                if (!isExpedition) break;
            case 'expedition_recruit':
                return { url: CAMP_ART_FILES.outcomeExpeditionRecruit, focalPos: '50% 60%' };
            case 'haul':
            case 'returned':
            case 'success':
                if (!isExpedition) break;
            case 'expedition_haul':
                return { url: CAMP_ART_FILES.outcomeExpeditionHaul, focalPos: '50% 60%' };
            case 'scavenge':
                if (!isExpedition) break;
            case 'expedition_scavenge':
                return { url: CAMP_ART_FILES.outcomeExpeditionScavenge, focalPos: '50% 60%' };
        }
    }

    // 第二层：题材缺失或未知才按标题/正文兜底；探险封套保留五类文本分流。
    if (isExpedition) {
        if (/撤回|撤退|负伤撤|折返|受挫|突围|逃离|中止/.test(text)) {
            return { url: CAMP_ART_FILES.outcomeExpeditionRetreat, focalPos: '50% 60%' };
        }
        if (/遇敌|交火|战斗|伏击|激战|击溃|火拼|迎战/.test(text)) {
            return { url: CAMP_ART_FILES.outcomeExpeditionCombat, focalPos: '50% 60%' };
        }
        if (/幸存者|招募|收留|结伴|同行|营救|救出/.test(text)) {
            return { url: CAMP_ART_FILES.outcomeExpeditionRecruit, focalPos: '50% 60%' };
        }
        if (/满载|丰收|大获|归队|返营|带回物资|满囊/.test(text)) {
            return { url: CAMP_ART_FILES.outcomeExpeditionHaul, focalPos: '50% 60%' };
        }
        return { url: CAMP_ART_FILES.outcomeExpeditionScavenge, focalPos: '50% 60%' };
    }

    // 营地事件与危机分流（12 类含通用兜底）
    if (/酸雨|酸蚀|酸雾/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeAcidRain, focalPos: '50% 60%' };
    }
    if (/尸潮|丧尸|感染|尸群/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeHordeDefense, focalPos: '50% 60%' };
    }
    if (/兽群|狼群|变异兽|猎犬|野兽|夜袭血迹/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeBeastNightRaid, focalPos: '50% 60%' };
    }
    if (/寒潮|暴雪|极寒|严寒|风雪/.test(text)) {
        // 寒潮图 70%–80% 含亮雪而 80%–100% 为深炭暗区，将 focalPos 调至 50% 75%（画面上移）把深暗区托入标题带，配合既有双层渐变遮罩保证白字可读
        return { url: CAMP_ART_FILES.outcomeColdSnap, focalPos: '50% 75%' };
    }
    if (/铁锈帮|掠夺|突袭|伏击|来袭|强盗|火拼|叛/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeRaidClash, focalPos: '50% 60%' };
    }
    if (/药|诊所|伤|疫|病|医疗|急救|救治/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeMedicalCare, focalPos: '50% 60%' };
    }
    if (/水|井|林|农|菜|田|畜/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeWaterFarm, focalPos: '50% 60%' };
    }
    if (/物资|粮|超市|货架|仓库|储藏|窃|盗|偷|争食/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeSupplyTheft, focalPos: '50% 60%' };
    }
    if (/国道|公路|哨站|废铁|工厂|工坊|工棚|坍塌|塌方|抢险|失火|着火|冒烟/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeWorkshopCollapse, focalPos: '50% 60%' };
    }
    if (/争吵|争执|冲突|纠纷|骚动|内讧|口角|对峙|闹事/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeCampDispute, focalPos: '50% 60%' };
    }
    if (/来访|访客|陌生|叩门|敲门|流民|行商|旅人|流浪|借宿|拾荒者|过路|求救|求助/.test(text)) {
        return { url: CAMP_ART_FILES.outcomeStrangerVisitor, focalPos: '50% 60%' };
    }
    return { url: CAMP_ART_FILES.outcomeCampGeneral, focalPos: '50% 60%' };
}

// 统一解析 9 类建筑对应的语义键（供 3D 模型素材表与运行动画共用）
export function resolveBuildingKind(buildingId, category = 'facility') {
    const id = String(buildingId || '').toLowerCase();
    const cat = String(category || 'facility').toLowerCase();
    if (id.includes('hearth') || id.includes('fire') || id.includes('core') || id.includes('thermal') || cat === 'core') return 'hearth';
    if (id.includes('well') || id.includes('water') || id.includes('pump') || id.includes('biogas')) return 'well';
    if (id.includes('garden') || id.includes('farm') || id.includes('crop') || id.includes('greenhouse')) return 'garden';
    if (id.includes('salvage') || id.includes('lumber') || id.includes('wood') || id.includes('shed') || id.includes('storage')) return 'salvage';
    if (id.includes('med') || id.includes('clinic') || id.includes('infirmary') || id.includes('hospital') || id.includes('chem') || cat === 'medical') return 'medical';
    if (id.includes('wall') || id.includes('fence') || id.includes('barricade') || cat === 'wall') return 'wall';
    if (id.includes('tower') || id.includes('turret') || id.includes('bunker') || id.includes('guard') || id.includes('radar') || cat === 'defense') return 'watchtower';
    if (id.includes('tent') || id.includes('bunk') || id.includes('cabin') || id.includes('dorm') || cat === 'shelter') return 'tent';
    if (id.includes('workshop') || id.includes('craft') || id.includes('forge') || id.includes('bench') || id.includes('smelter') || id.includes('machine') || id.includes('diesel') || id.includes('battery') || id.includes('design') || id.includes('trade') || cat === 'facility') return 'workshop';
    if (cat === 'production') return 'salvage';
    return 'workshop';
}

const ISO_BUILDING_BY_KIND = Object.freeze({
    hearth: [CAMP_ART_FILES.isoHearthLv1, CAMP_ART_FILES.isoHearthLv2],
    tent: [CAMP_ART_FILES.isoTentLv1, CAMP_ART_FILES.isoTentLv2],
    well: [CAMP_ART_FILES.isoWellLv1, CAMP_ART_FILES.isoWellLv2],
    garden: [CAMP_ART_FILES.isoGardenLv1, CAMP_ART_FILES.isoGardenLv2],
    salvage: [CAMP_ART_FILES.isoSalvageLv1, CAMP_ART_FILES.isoSalvageLv2],
    medical: [CAMP_ART_FILES.isoMedicalLv1, CAMP_ART_FILES.isoMedicalLv2],
    wall: [CAMP_ART_FILES.isoWallLv1, CAMP_ART_FILES.isoWallLv2],
    watchtower: [CAMP_ART_FILES.isoWatchtowerLv1, CAMP_ART_FILES.isoWatchtowerLv2],
    workshop: [CAMP_ART_FILES.isoWorkshopLv1, CAMP_ART_FILES.isoWorkshopLv2],
});

// 按建筑 ID + 等级（Lv.1 / Lv.2+）精确返回透明背景 3D 等距模型 WebP
export function getBuildingIsoArtUrl(buildingId, level = 1, category = 'facility') {
    const kind = resolveBuildingKind(buildingId, category);
    const pair = ISO_BUILDING_BY_KIND[kind] || ISO_BUILDING_BY_KIND.workshop;
    const lv = Math.max(1, Number(level) || 1);
    return lv >= 2 ? pair[1] : pair[0];
}

const DESK_SKETCH_BY_KIND = Object.freeze({
    hearth: CAMP_ART_FILES.deskSketchHearth,
    tent: CAMP_ART_FILES.deskSketchTent,
    well: CAMP_ART_FILES.deskSketchWell,
    garden: CAMP_ART_FILES.deskSketchGarden,
    salvage: CAMP_ART_FILES.deskSketchSalvage,
    medical: CAMP_ART_FILES.deskSketchMedical,
    wall: CAMP_ART_FILES.deskSketchWall,
    watchtower: CAMP_ART_FILES.deskSketchWatchtower,
    workshop: CAMP_ART_FILES.deskSketchWorkshop,
});

export function getDeskMapBgUrl() {
    return CAMP_ART_FILES.deskMapBg;
}

const SURVEY_MAPS = Object.freeze({
    brick_kiln: CAMP_ART_FILES.regionSurveyMap,
    riverbank: CAMP_ART_FILES.regionSurveyRiverbank,
    farmland: CAMP_ART_FILES.regionSurveyFarmland,
    scrapyard: CAMP_ART_FILES.regionSurveyScrapyard,
    highway_gate: CAMP_ART_FILES.regionSurveyHighwayGate,
    fortress_wall: CAMP_ART_FILES.regionSurveyFortressWall,
    substation: CAMP_ART_FILES.regionSurveySubstation,
});

export function getRegionSurveyMapUrl(terrainId) {
    const id = String(terrainId ?? '').trim().toLowerCase().replace(/-/g, '_');
    if (Object.hasOwn(SURVEY_MAPS, id)) return SURVEY_MAPS[id];
    // 旧档别名只匹配地形目录中的完整词，不把未知 ID 当作地貌描述猜测。
    const terrain = Object.values(CAMP_TERRAIN_CATALOG).find(t => t.keywords.includes(id) || t.name === id);
    return SURVEY_MAPS[terrain?.terrainId] || CAMP_ART_FILES.regionSurveyMap;
}

export function getSpireRoomSceneBgUrl(kind) {
    switch (kind) {
        case 'scavenge': return CAMP_ART_FILES.spireRoomScavenge;
        case 'rest': return CAMP_ART_FILES.spireRoomRest;
        case 'merchant': return CAMP_ART_FILES.spireRoomMerchant;
        case 'scout': return CAMP_ART_FILES.spireRoomScout;
        case 'event': return CAMP_ART_FILES.spireRoomEvent;
        default: return null;
    }
}

export function getSpireMapBgUrl(biome) {
    switch (String(biome ?? '').trim().toLowerCase()) {
        case 'urban_ruin': return CAMP_ART_FILES.spireMapUrbanRuin;
        case 'clinic_ruin': return CAMP_ART_FILES.spireMapClinicRuin;
        case 'industrial': return CAMP_ART_FILES.spireMapIndustrial;
        case 'ambush_zone':
        case 'highway': return CAMP_ART_FILES.spireMapHighway;
        case 'forest': return CAMP_ART_FILES.spireMapForest;
        case 'cold_bunker': return CAMP_ART_FILES.spireMapColdBunker;
        default: return null;
    }
}

// 按分区地貌与双态（oil/desk）返回专属底图 URL（7 大地形全部拥有独立油画与炭笔图纸底图）
export function getZoneTerrainUrl(zone = null, viewMode = 'oil', timePhase = 'dusk') {
    const biome = String(zone?.biome || 'yard');
    const isDesk = viewMode === 'desk';
    if (biome === 'farm') {
        return isDesk ? CAMP_ART_FILES.zoneFarmDesk : CAMP_ART_FILES.zoneFarmOil;
    }
    if (biome === 'wall') {
        return isDesk ? CAMP_ART_FILES.zoneWallDesk : CAMP_ART_FILES.zoneWallOil;
    }
    if (biome === 'gate') {
        return isDesk ? CAMP_ART_FILES.zoneGateDesk : CAMP_ART_FILES.zoneGateOil;
    }
    if (biome === 'scrapyard') {
        return isDesk ? CAMP_ART_FILES.zoneScrapyardDesk : CAMP_ART_FILES.zoneScrapyardOil;
    }
    if (biome === 'river') {
        return isDesk ? CAMP_ART_FILES.zoneRiverDesk : CAMP_ART_FILES.zoneRiverOil;
    }
    if (biome === 'substation') {
        return isDesk ? CAMP_ART_FILES.zoneSubstationDesk : CAMP_ART_FILES.zoneSubstationOil;
    }
    return isDesk ? CAMP_ART_FILES.deskMapBg : getIsoTerrainUrl(timePhase);
}

export function getDeskSketchUrl(buildingId, category = 'facility', isConstruction = false) {
    if (isConstruction) return CAMP_ART_FILES.deskSketchConstruction;
    const kind = resolveBuildingKind(buildingId, category);
    return DESK_SKETCH_BY_KIND[kind] || CAMP_ART_FILES.deskSketchWorkshop;
}

// 末世农牧菜畦与畜棚专属美术素材（油画实景透明立牌 × 布防图纸正片叠底炭笔草图）
export function getHomesteadArtUrl(kind = 'bed', item = null, viewMode = 'oil') {
    const isDesk = viewMode === 'desk';
    if (kind === 'pen') {
        if (isDesk) return CAMP_ART_FILES.deskSketchPen;
        const count = Number(item?.count) || 0;
        const sp = String(item?.speciesId || '');
        if (count > 0 && sp === 'coop_chicken') return CAMP_ART_FILES.hsPenChicken;
        if (count > 0 && sp === 'ash_rabbit') return CAMP_ART_FILES.hsPenRabbit;
        if (count > 0 && sp === 'wasteland_goat') return CAMP_ART_FILES.hsPenGoat;
        return CAMP_ART_FILES.hsPenEmpty;
    }
    if (isDesk) return CAMP_ART_FILES.deskSketchGarden;
    if (item?.tarpCovered) return CAMP_ART_FILES.hsCropTarp;
    if (item?.cropId) return CAMP_ART_FILES.hsCropGrowing;
    return CAMP_ART_FILES.hsCropEmpty;
}

// 详情卡/目录卡也直接使用对应等级的 3D 等距模型，方便升级前后直观对比
export function getBuildingArtUrl(buildingId, category = 'facility', level = 1) {
    return getBuildingIsoArtUrl(buildingId, level, category);
}

export function getResourceArtUrl(iconOrId) {
    const key = String(iconOrId || '').toLowerCase();
    if (key.includes('food') || key.includes('ration') || key.includes('meal')) return CAMP_ART_FILES.food;
    if (key.includes('water') || key.includes('aqua')) return CAMP_ART_FILES.water;
    if (key.includes('wood') || key.includes('lumber') || key.includes('timber')) return CAMP_ART_FILES.wood;
    if (key.includes('scrap') || key.includes('iron') || key.includes('metal') || key.includes('steel') || key.includes('alloy') || key.includes('component') || key.includes('scrip')) return CAMP_ART_FILES.scrap;
    if (key.includes('med') || key.includes('drug') || key.includes('herb') || key.includes('chem')) return CAMP_ART_FILES.medicine;
    if (key.includes('power') || key.includes('elec') || key.includes('energy') || key.includes('fuel') || key.includes('battery') || key.includes('core_cell')) return CAMP_ART_FILES.power;
    return CAMP_ART_FILES.scrap;
}

export function getBagItemArtUrl(itemIdOrName) {
    const key = String(itemIdOrName ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    if (/压缩口粮|干粮|\b(?:rations?|dry food)\b/.test(key)) return CAMP_ART_FILES.bagRation;
    if (/绷带|纱布|\b(?:bandages?|gauze)\b/.test(key)) return CAMP_ART_FILES.bagBandage;
    if (/抗生素|药瓶|\b(?:antibiotics?|medicine bottle)\b/.test(key)) return CAMP_ART_FILES.bagAntibiotic;
    if (/闪光弹|震撼弹|手雷|破片雷|\b(?:flash ?bang|grenade|stun bomb)\b/.test(key)) return CAMP_ART_FILES.bagFlashbang;
    if (/止痛针|肾上腺素|急救针|\b(?:stim|adren|adrenaline|med ?shot|painkiller)\b/.test(key)) return CAMP_ART_FILES.bagStim;
    if (/净水片|净水胶囊|\b(?:purifier|water purification|water tablets?)\b/.test(key)) return CAMP_ART_FILES.bagPurifier;
    return '';
}

export function getUiArtUrl(kind) {
    const key = String(kind || '').toLowerCase();
    if (key === 'camp' || key === 'crest') return getShelterCrestUrl();
    if (key === 'expedition' || key === 'compass') return CAMP_ART_FILES.uiIconExpedition;
    if (CAMP_ART_FILES[key]) return CAMP_ART_FILES[key];
    return CAMP_ART_FILES.facility;
}

function renderArtImg(src, size, cls = '', alt = '') {
    const clsAttr = cls ? ` class="igs-camp-art-img ${escapeAttr(cls)}"` : ' class="igs-camp-art-img"';
    return `<img${clsAttr} src="${escapeAttr(src)}" width="${size}" height="${size}" alt="${escapeAttr(alt)}" decoding="async" draggable="false">`;
}

// 灰烬坐标 · 余烬棱晶。内联 SVG 共享文档 ID 空间，避免隐藏面板的渐变被其他纹章引用。
let crestSequence = 0;
export function shelterCrestImg(size = 28, cls = '') {
    // 营地地图容器只接收 img 美术层；同源矢量以独立图像绘制，不在地图 DOM 混入 SVG 节点。
    if (/\bigs-camp-(?:head-art|tab-art|crest|hud-art)\b/.test(cls)) {
        return renderArtImg(getShelterCrestUrl(), escapeAttr(size), cls);
    }
    const id = `igs-shelter-ember-${++crestSequence}`;
    const edge = escapeAttr(size);
    const classes = cls ? `igs-camp-art-img ${escapeAttr(cls)}` : 'igs-camp-art-img';
    return `<svg xmlns="http://www.w3.org/2000/svg" class="${classes}" width="${edge}" height="${edge}" viewBox="0 0 36 36" aria-hidden="true" focusable="false" fill="none">
  <defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0">
    <stop stop-color="#e4a957"/><stop offset="1" stop-color="#f7e8cc"/>
  </linearGradient></defs>
  <g stroke="rgba(232,226,214,0.72)" stroke-width="1.25">
    <path d="M3 16 16 3M20 3 33 16M33 20 20 33M16 33 3 20"/>
    <path d="M18 0v5M36 18h-5M18 36v-5M0 18h5"/>
  </g>
  <path fill="url(#${id})" d="M18 7 11 20 17 27 15 20Z M18 7 25 20 19 27 21 20Z"/>
</svg>`;
}

// 仍需 URL 的图片/背景调用方使用相同矢量源，保持 URL 稳定。
const SHELTER_CREST_URL = `data:image/svg+xml,${encodeURIComponent(shelterCrestImg(36))}`;

export function expeditionIconImg(size = 18, cls = '') {
    return renderArtImg(CAMP_ART_FILES.uiIconExpedition, size, cls, '探索罗盘');
}

export function isoBuildingArtImg(buildingId, level = 1, category = 'facility', size = 124, cls = '', alt = '') {
    return renderArtImg(getBuildingIsoArtUrl(buildingId, level, category), size, cls, alt);
}

export function buildingArtImg(buildingId, category, size = 48, cls = '', level = 1) {
    return renderArtImg(getBuildingArtUrl(buildingId, category, level), size, cls);
}

export function tileArtImg(kind, size = 48, cls = '') {
    const src = kind === 'locked' ? CAMP_ART_FILES.isoLockedPad : (kind === 'construction' ? CAMP_ART_FILES.isoConstruction : CAMP_ART_FILES.empty);
    return renderArtImg(src, size, cls);
}

export function resourceArtImg(iconOrId, size = 18, cls = '') {
    return renderArtImg(getResourceArtUrl(iconOrId), size, cls);
}

export function getEmotionArtUrl(kind = 'death-farewell') {
    const k = String(kind || '').toLowerCase();
    if (k === 'gameover-shortage' || k === 'shortage') return CAMP_ART_FILES.emotionGameOverShortage;
    if (k === 'gameover-burnout' || k === 'burnout') return CAMP_ART_FILES.emotionGameOverBurnout;
    return CAMP_ART_FILES.emotionDeathFarewell;
}

export function uiArtImg(name, size = 18, cls = '') {
    const url = getUiArtUrl(name);
    return url === SHELTER_CREST_URL ? shelterCrestImg(size, cls) : renderArtImg(url, size, cls);
}

// 开局欢迎页优先预载的基础地图、捏人影棚与核心建筑底材（约 1.4MB）
export function getCorePreloadCampAssetUrls() {
    return [
        { label: '营地主地图', category: 'map', url: CAMP_ART_FILES.isoTerrain },
        { label: '营地夜景图', category: 'map', url: CAMP_ART_FILES.isoTerrainNight },
        { label: '布防图纸', category: 'map', url: CAMP_ART_FILES.deskMapBg },
        { label: '立绘影棚背板', category: 'ui', url: CAMP_ART_FILES.uiPortraitBackdrop },
        { label: '界面暗岩画布', category: 'ui', url: CAMP_ART_FILES.uiOilCanvasDark },
        { label: '卡片厚涂底材', category: 'ui', url: CAMP_ART_FILES.uiOilSurfaceCard },
        { label: '浅色笔触底材', category: 'ui', url: CAMP_ART_FILES.uiOilBrushLight },
        { label: '火塘模型', category: 'map', url: CAMP_ART_FILES.isoHearthLv1 },
        { label: '帐篷模型', category: 'map', url: CAMP_ART_FILES.isoTentLv1 },
        { label: '工棚模型', category: 'map', url: CAMP_ART_FILES.isoSalvageLv1 },
        { label: '施工脚手架', category: 'map', url: CAMP_ART_FILES.isoConstruction },
    ].filter((item) => Boolean(item.url));
}
