// 营地面板正规游戏美术素材表（WebP 厚涂废土写实风格，零 SVG 简笔画）。
// 构建期由 build-survival.js 自动同步 app/assets/survival-camp/*.webp 至 app/dist/survival-camp/ 并改写相对路径。

const CAMP_ART_FILES = Object.freeze({
    terrain: new URL('../../../assets/survival-camp/terrain-map.webp', import.meta.url).href,
    // 建筑插画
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
    return CAMP_ART_FILES.terrain;
}

// 优先按具体建筑 ID 精确匹配，其次按建筑分类兜底
export function getBuildingArtUrl(buildingId, category = 'facility') {
    const id = String(buildingId || '').toLowerCase();
    const cat = String(category || 'facility').toLowerCase();
    if (id.includes('hearth') || id.includes('fire') || id.includes('core') || cat === 'core') return CAMP_ART_FILES.core;
    if (id.includes('well') || id.includes('water') || id.includes('pump')) return CAMP_ART_FILES.well;
    if (id.includes('garden') || id.includes('farm') || id.includes('crop') || id.includes('greenhouse')) return CAMP_ART_FILES.garden;
    if (id.includes('med') || id.includes('clinic') || id.includes('infirmary') || id.includes('hospital') || cat === 'medical') return CAMP_ART_FILES.medical;
    if (id.includes('wall') || id.includes('fence') || id.includes('barricade') || cat === 'wall') return CAMP_ART_FILES.wall;
    if (id.includes('tower') || id.includes('turret') || id.includes('bunker') || id.includes('guard') || cat === 'defense') return CAMP_ART_FILES.defense;
    if (id.includes('tent') || id.includes('bunk') || id.includes('cabin') || id.includes('dorm') || cat === 'shelter') return CAMP_ART_FILES.shelter;
    if (cat === 'production') return CAMP_ART_FILES.facility;
    return CAMP_ART_FILES.facility;
}

export function getResourceArtUrl(iconOrId) {
    const key = String(iconOrId || '').toLowerCase();
    if (key.includes('food') || key.includes('ration') || key.includes('meal')) return CAMP_ART_FILES.food;
    if (key.includes('water') || key.includes('aqua')) return CAMP_ART_FILES.water;
    if (key.includes('wood') || key.includes('lumber') || key.includes('timber')) return CAMP_ART_FILES.wood;
    if (key.includes('scrap') || key.includes('iron') || key.includes('metal') || key.includes('steel')) return CAMP_ART_FILES.scrap;
    if (key.includes('med') || key.includes('drug') || key.includes('herb')) return CAMP_ART_FILES.medicine;
    if (key.includes('power') || key.includes('elec') || key.includes('energy') || key.includes('fuel') || key.includes('battery')) return CAMP_ART_FILES.power;
    return CAMP_ART_FILES.scrap;
}

export function getUiArtUrl(kind) {
    const key = String(kind || '').toLowerCase();
    if (key === 'camp') return CAMP_ART_FILES.core;
    if (CAMP_ART_FILES[key]) return CAMP_ART_FILES[key];
    return CAMP_ART_FILES.facility;
}

function renderArtImg(src, size, cls = '', alt = '') {
    const clsAttr = cls ? ` class="igs-camp-art-img ${escapeAttr(cls)}"` : ' class="igs-camp-art-img"';
    return `<img${clsAttr} src="${escapeAttr(src)}" width="${size}" height="${size}" alt="${escapeAttr(alt)}" decoding="async" draggable="false">`;
}

export function buildingArtImg(buildingId, category, size = 48, cls = '') {
    return renderArtImg(getBuildingArtUrl(buildingId, category), size, cls);
}

export function tileArtImg(kind, size = 48, cls = '') {
    const src = kind === 'locked' ? CAMP_ART_FILES.lock : CAMP_ART_FILES.empty;
    return renderArtImg(src, size, cls);
}

export function resourceArtImg(iconOrId, size = 18, cls = '') {
    return renderArtImg(getResourceArtUrl(iconOrId), size, cls);
}

export function uiArtImg(name, size = 18, cls = '') {
    return renderArtImg(getUiArtUrl(name), size, cls);
}
