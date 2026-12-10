// 零外置生图 API 视觉流水线（Phase 2B）：
// - Level A：0ms 表现主义厚涂油画底座 × 15 种建筑壳体校准锚点 × 5 种色温罩染 × 28 种厚涂油画笔触主题挂件合成器
// - Level B：实时 3×3 Sobel 边缘提取 + 炭笔纸纹对比映射（白底透明化，配合 mix-blend-mode: multiply 融入牛皮纸布防图）
// - Level C：冷灰/牛皮纸融合工程蓝图档案卡 HTML 渲染 + 个人废土图鉴库持久化（localStorage）

import {
    getBuildingIsoArtUrl,
    getDeskSketchUrl,
} from './camp-panel-icons.js';
import {
    computeAtomScore,
    describeAtomEntry,
} from '../../survival/generative-atoms.js';

export const KITBASH_LIBRARY_STORAGE_KEY = 'igs_surv_custom_blueprint_lib_v1';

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

// 全部 15 种建筑壳体 -> 复用现有 9 套厚涂油画等距 .webp 底座 + 归一化锚点 { roof, facade, door, yard }
export const KITBASH_SHELL_CONFIGS = Object.freeze({
    hearth_core: Object.freeze({
        id: 'hearth_core',
        label: '核心窑炉',
        baseKind: 'hearth',
        baseLevel: 2,
        category: 'core',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.24, scale: 1.00 },
            facade: { x: 0.44, y: 0.49, scale: 0.96 },
            door: { x: 0.53, y: 0.62, scale: 0.94 },
            yard: { x: 0.34, y: 0.77, scale: 0.95 },
        }),
    }),
    iron_container: Object.freeze({
        id: 'iron_container',
        label: '铁皮集装箱',
        baseKind: 'workshop',
        baseLevel: 1,
        category: 'facility',
        anchors: Object.freeze({
            roof: { x: 0.49, y: 0.28, scale: 0.98 },
            facade: { x: 0.40, y: 0.52, scale: 1.00 },
            door: { x: 0.60, y: 0.59, scale: 0.95 },
            yard: { x: 0.31, y: 0.76, scale: 0.95 },
        }),
    }),
    brick_house: Object.freeze({
        id: 'brick_house',
        label: '砖石小屋',
        baseKind: 'medical',
        baseLevel: 2,
        category: 'medical',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.25, scale: 1.00 },
            facade: { x: 0.41, y: 0.50, scale: 0.98 },
            door: { x: 0.58, y: 0.60, scale: 0.95 },
            yard: { x: 0.33, y: 0.78, scale: 0.94 },
        }),
    }),
    wood_shack: Object.freeze({
        id: 'wood_shack',
        label: '拼木工棚',
        baseKind: 'salvage',
        baseLevel: 1,
        category: 'production',
        anchors: Object.freeze({
            roof: { x: 0.48, y: 0.29, scale: 0.96 },
            facade: { x: 0.42, y: 0.53, scale: 0.95 },
            door: { x: 0.57, y: 0.61, scale: 0.92 },
            yard: { x: 0.30, y: 0.77, scale: 0.96 },
        }),
    }),
    glass_greenhouse: Object.freeze({
        id: 'glass_greenhouse',
        label: '废土玻璃温室',
        baseKind: 'garden',
        baseLevel: 2,
        category: 'production',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.28, scale: 0.96 },
            facade: { x: 0.42, y: 0.52, scale: 0.94 },
            door: { x: 0.58, y: 0.61, scale: 0.90 },
            yard: { x: 0.33, y: 0.78, scale: 1.00 },
        }),
    }),
    bunker_hatch: Object.freeze({
        id: 'bunker_hatch',
        label: '地堡掩体井口',
        baseKind: 'wall',
        baseLevel: 2,
        category: 'wall',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.31, scale: 0.92 },
            facade: { x: 0.43, y: 0.54, scale: 0.94 },
            door: { x: 0.56, y: 0.60, scale: 0.92 },
            yard: { x: 0.34, y: 0.77, scale: 1.00 },
        }),
    }),
    watch_tower: Object.freeze({
        id: 'watch_tower',
        label: '高架哨塔',
        baseKind: 'watchtower',
        baseLevel: 2,
        category: 'defense',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.19, scale: 0.94 },
            facade: { x: 0.47, y: 0.45, scale: 0.90 },
            door: { x: 0.53, y: 0.65, scale: 0.86 },
            yard: { x: 0.33, y: 0.79, scale: 0.96 },
        }),
    }),
    open_plaza: Object.freeze({
        id: 'open_plaza',
        label: '露天篝火广场',
        baseKind: 'hearth',
        baseLevel: 1,
        category: 'core',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.30, scale: 0.90 },
            facade: { x: 0.42, y: 0.51, scale: 0.92 },
            door: { x: 0.56, y: 0.60, scale: 0.92 },
            yard: { x: 0.36, y: 0.76, scale: 1.04 },
        }),
    }),
    kiln_furnace: Object.freeze({
        id: 'kiln_furnace',
        label: '重工熔炉坊',
        baseKind: 'workshop',
        baseLevel: 2,
        category: 'facility',
        anchors: Object.freeze({
            roof: { x: 0.48, y: 0.23, scale: 1.00 },
            facade: { x: 0.40, y: 0.50, scale: 0.98 },
            door: { x: 0.58, y: 0.60, scale: 0.96 },
            yard: { x: 0.31, y: 0.77, scale: 0.98 },
        }),
    }),
    canvas_tents: Object.freeze({
        id: 'canvas_tents',
        label: '防风帆布营帐',
        baseKind: 'tent',
        baseLevel: 1,
        category: 'shelter',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.30, scale: 0.94 },
            facade: { x: 0.41, y: 0.54, scale: 0.92 },
            door: { x: 0.57, y: 0.62, scale: 0.94 },
            yard: { x: 0.33, y: 0.78, scale: 0.96 },
        }),
    }),
    garage_bay: Object.freeze({
        id: 'garage_bay',
        label: '改装车库车间',
        baseKind: 'salvage',
        baseLevel: 2,
        category: 'facility',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.26, scale: 0.98 },
            facade: { x: 0.39, y: 0.50, scale: 1.00 },
            door: { x: 0.58, y: 0.60, scale: 1.00 },
            yard: { x: 0.30, y: 0.78, scale: 0.98 },
        }),
    }),
    water_cistern: Object.freeze({
        id: 'water_cistern',
        label: '蓄水过滤站',
        baseKind: 'well',
        baseLevel: 2,
        category: 'production',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.26, scale: 0.96 },
            facade: { x: 0.44, y: 0.50, scale: 0.94 },
            door: { x: 0.56, y: 0.62, scale: 0.90 },
            yard: { x: 0.34, y: 0.78, scale: 0.96 },
        }),
    }),
    radio_mast: Object.freeze({
        id: 'radio_mast',
        label: '无线电中继塔',
        baseKind: 'watchtower',
        baseLevel: 1,
        category: 'facility',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.18, scale: 1.00 },
            facade: { x: 0.46, y: 0.46, scale: 0.92 },
            door: { x: 0.54, y: 0.64, scale: 0.88 },
            yard: { x: 0.34, y: 0.79, scale: 0.94 },
        }),
    }),
    market_stall: Object.freeze({
        id: 'market_stall',
        label: '拾荒易物棚',
        baseKind: 'tent',
        baseLevel: 2,
        category: 'facility',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.28, scale: 0.96 },
            facade: { x: 0.41, y: 0.52, scale: 0.96 },
            door: { x: 0.58, y: 0.60, scale: 0.98 },
            yard: { x: 0.32, y: 0.78, scale: 1.00 },
        }),
    }),
    fort_bastion: Object.freeze({
        id: 'fort_bastion',
        label: '重装防线堡垒',
        baseKind: 'wall',
        baseLevel: 1,
        category: 'defense',
        anchors: Object.freeze({
            roof: { x: 0.50, y: 0.27, scale: 0.96 },
            facade: { x: 0.41, y: 0.52, scale: 0.98 },
            door: { x: 0.57, y: 0.61, scale: 0.94 },
            yard: { x: 0.32, y: 0.78, scale: 1.02 },
        }),
    }),
});

// 5 种冷灰/废土厚涂色温罩染档案
export const KITBASH_TINT_PROFILES = Object.freeze({
    amber_magenta: Object.freeze({
        id: 'amber_magenta',
        label: '霓虹余晖',
        glazeColor: 'rgba(182, 112, 142, 0.22)',
        highlightColor: 'rgba(232, 166, 98, 0.20)',
        shadowColor: 'rgba(34, 24, 46, 0.24)',
        accentHex: '#d4849c',
    }),
    cold_steel: Object.freeze({
        id: 'cold_steel',
        label: '冷枪钢灰',
        glazeColor: 'rgba(98, 128, 158, 0.22)',
        highlightColor: 'rgba(186, 208, 232, 0.16)',
        shadowColor: 'rgba(18, 25, 34, 0.26)',
        accentHex: '#8eb1d4',
    }),
    moss_green: Object.freeze({
        id: 'moss_green',
        label: '潮湿苔绿',
        glazeColor: 'rgba(84, 122, 96, 0.24)',
        highlightColor: 'rgba(164, 194, 152, 0.15)',
        shadowColor: 'rgba(18, 30, 24, 0.25)',
        accentHex: '#8db493',
    }),
    hazard_rust: Object.freeze({
        id: 'hazard_rust',
        label: '铁锈警戒',
        glazeColor: 'rgba(148, 86, 62, 0.22)',
        highlightColor: 'rgba(212, 134, 88, 0.16)',
        shadowColor: 'rgba(32, 20, 18, 0.26)',
        accentHex: '#c47b5c',
    }),
    warm_ochre: Object.freeze({
        id: 'warm_ochre',
        label: '余烬赭灰',
        glazeColor: 'rgba(162, 128, 92, 0.20)',
        highlightColor: 'rgba(222, 188, 136, 0.16)',
        shadowColor: 'rgba(28, 24, 20, 0.24)',
        accentHex: '#c7aa82',
    }),
});

// 28 种主题挂件清单（含校准锚点槽位与厚涂油画语义）
export const KITBASH_PROP_CATALOG = Object.freeze({
    neon_tubes: Object.freeze({ id: 'neon_tubes', label: '霓虹灯管光晕', slot: 'facade' }),
    roof_megaphone: Object.freeze({ id: 'roof_megaphone', label: '屋顶大喇叭', slot: 'roof' }),
    warm_window_glow: Object.freeze({ id: 'warm_window_glow', label: '暖色门窗溢光', slot: 'door' }),
    chimney_plume: Object.freeze({ id: 'chimney_plume', label: '烟囱烟羽', slot: 'roof' }),
    red_cross_flag: Object.freeze({ id: 'red_cross_flag', label: '红十字旗', slot: 'roof' }),
    climbing_vines: Object.freeze({ id: 'climbing_vines', label: '攀缘藤蔓', slot: 'facade' }),
    tavern_barrel_sign: Object.freeze({ id: 'tavern_barrel_sign', label: '酒桶招牌', slot: 'door' }),
    sandbag_emplacement: Object.freeze({ id: 'sandbag_emplacement', label: '沙袋炮位', slot: 'yard' }),
    solar_panels: Object.freeze({ id: 'solar_panels', label: '太阳能板', slot: 'roof' }),
    radar_dish: Object.freeze({ id: 'radar_dish', label: '雷达锅', slot: 'roof' }),
    crane_arm: Object.freeze({ id: 'crane_arm', label: '机械臂', slot: 'roof' }),
    graffiti_board: Object.freeze({ id: 'graffiti_board', label: '涂鸦木牌', slot: 'facade' }),
    quilt_soundproof: Object.freeze({ id: 'quilt_soundproof', label: '棉被隔音板', slot: 'facade' }),
    fairy_string_lights: Object.freeze({ id: 'fairy_string_lights', label: '彩灯串', slot: 'facade' }),
    water_tower_tank: Object.freeze({ id: 'water_tower_tank', label: '水塔', slot: 'roof' }),
    antenna_array: Object.freeze({ id: 'antenna_array', label: '天线阵', slot: 'roof' }),
    searchlight_beam: Object.freeze({ id: 'searchlight_beam', label: '探照灯束', slot: 'roof' }),
    pa_speakers: Object.freeze({ id: 'pa_speakers', label: '高音音响', slot: 'facade' }),
    barbed_wire: Object.freeze({ id: 'barbed_wire', label: '铁丝网', slot: 'yard' }),
    oil_drum_fire: Object.freeze({ id: 'oil_drum_fire', label: '汽油桶篝火', slot: 'yard' }),
    tarp_canopy: Object.freeze({ id: 'tarp_canopy', label: '帆布雨棚', slot: 'door' }),
    crate_stack: Object.freeze({ id: 'crate_stack', label: '物资木箱堆', slot: 'yard' }),
    pipe_manifold: Object.freeze({ id: 'pipe_manifold', label: '工业管汇', slot: 'facade' }),
    wind_turbine: Object.freeze({ id: 'wind_turbine', label: '小型风力机', slot: 'roof' }),
    hanging_lanterns: Object.freeze({ id: 'hanging_lanterns', label: '铁艺吊灯', slot: 'door' }),
    biohazard_stencil: Object.freeze({ id: 'biohazard_stencil', label: '警示喷漆', slot: 'facade' }),
    herb_planters: Object.freeze({ id: 'herb_planters', label: '药草种植箱', slot: 'yard' }),
    steel_shutters: Object.freeze({ id: 'steel_shutters', label: '钢板卷帘门', slot: 'door' }),
});

export const KITBASH_PROP_IDS = Object.freeze(Object.keys(KITBASH_PROP_CATALOG));

const PROP_ALIASES = Object.freeze({
    neon: 'neon_tubes',
    neon_sign: 'neon_tubes',
    megaphone: 'roof_megaphone',
    loudspeaker: 'roof_megaphone',
    window_glow: 'warm_window_glow',
    warm_glow: 'warm_window_glow',
    chimney: 'chimney_plume',
    smoke_stack: 'chimney_plume',
    med_flag: 'red_cross_flag',
    medical_flag: 'red_cross_flag',
    vines: 'climbing_vines',
    ivy: 'climbing_vines',
    barrel_sign: 'tavern_barrel_sign',
    pub_sign: 'tavern_barrel_sign',
    sandbags: 'sandbag_emplacement',
    sandbag_wall: 'sandbag_emplacement',
    solar: 'solar_panels',
    solar_array: 'solar_panels',
    radar: 'radar_dish',
    satellite_dish: 'radar_dish',
    mechanical_arm: 'crane_arm',
    hoist_arm: 'crane_arm',
    graffiti: 'graffiti_board',
    signboard: 'graffiti_board',
    soundproof_quilt: 'quilt_soundproof',
    padded_quilt: 'quilt_soundproof',
    string_lights: 'fairy_string_lights',
    festoon_lights: 'fairy_string_lights',
    water_tower: 'water_tower_tank',
    water_tank: 'water_tower_tank',
    antenna: 'antenna_array',
    radio_antenna: 'antenna_array',
    searchlight: 'searchlight_beam',
    spotlight: 'searchlight_beam',
    speakers: 'pa_speakers',
    speaker_stack: 'pa_speakers',
    wire_fence: 'barbed_wire',
    razor_wire: 'barbed_wire',
    burn_barrel: 'oil_drum_fire',
    drum_fire: 'oil_drum_fire',
    canopy: 'tarp_canopy',
    awning: 'tarp_canopy',
    crates: 'crate_stack',
    supply_crates: 'crate_stack',
    pipes: 'pipe_manifold',
    exhaust_pipes: 'pipe_manifold',
    windmill: 'wind_turbine',
    lanterns: 'hanging_lanterns',
    stencil: 'biohazard_stencil',
    warning_stencil: 'biohazard_stencil',
    planters: 'herb_planters',
    herb_boxes: 'herb_planters',
    shutters: 'steel_shutters',
    roller_door: 'steel_shutters',
});

const oilRenderCache = new Map();
const deskRenderCache = new Map();
const imageLoadCache = new Map();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function hashString32(input) {
    const str = String(input || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

function createSeededRandom(seedStr) {
    let s = parseInt(hashString32(seedStr), 16) || 0x12345678;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 0x100000000;
    };
}

export function normalizeKitbashPropId(rawProp) {
    const key = String(rawProp || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!key) return '';
    if (KITBASH_PROP_CATALOG[key]) return key;
    if (PROP_ALIASES[key]) return PROP_ALIASES[key];
    return '';
}

export function resolveKitbashVisualSpec(blueprint) {
    const bp = blueprint && typeof blueprint === 'object' ? blueprint : {};
    const rawSpec = bp.visualSpec && typeof bp.visualSpec === 'object'
        ? bp.visualSpec
        : (bp.visual && typeof bp.visual === 'object' ? bp.visual : bp);
    const rawShell = String(rawSpec.shell || rawSpec.visualShell || bp.visualShell || 'iron_container').trim().toLowerCase();
    const shell = KITBASH_SHELL_CONFIGS[rawShell] ? rawShell : 'iron_container';
    const rawTint = String(rawSpec.tint || rawSpec.colorTint || 'cold_steel').trim().toLowerCase();
    const tint = KITBASH_TINT_PROFILES[rawTint] ? rawTint : 'cold_steel';
    const rawProps = Array.isArray(rawSpec.props) ? rawSpec.props : (Array.isArray(bp.props) ? bp.props : []);
    const props = [];
    const seen = new Set();
    for (const p of rawProps) {
        const normalized = normalizeKitbashPropId(p);
        if (normalized && !seen.has(normalized)) {
            seen.add(normalized);
            props.push(normalized);
        }
    }
    const level = Math.max(1, Number(bp.level || rawSpec.level || KITBASH_SHELL_CONFIGS[shell].baseLevel) || 1);
    return {
        shell,
        shellConfig: KITBASH_SHELL_CONFIGS[shell],
        tint,
        tintProfile: KITBASH_TINT_PROFILES[tint],
        props,
        level,
        seed: String(bp.id || bp.blueprintId || bp.name || `${shell}:${tint}`),
    };
}

export function computeKitbashVisualHash(blueprint) {
    const spec = resolveKitbashVisualSpec(blueprint);
    const id = String(blueprint?.id || blueprint?.blueprintId || 'anon');
    const payload = JSON.stringify({
        id,
        shell: spec.shell,
        tint: spec.tint,
        props: spec.props,
        level: spec.level,
    });
    return `${id}:${hashString32(payload)}`;
}

// 同步 0ms 底座占位 URL（保证首帧不闪烁，并在 Node/无 Canvas 环境下兜底）
export function getKitbashShellFallbackUrl(blueprint, { viewMode = 'oil', level = null } = {}) {
    const spec = resolveKitbashVisualSpec(blueprint);
    const cfg = spec.shellConfig;
    const effLevel = level != null ? Math.max(1, Number(level) || 1) : cfg.baseLevel;
    if (viewMode === 'desk') {
        return getDeskSketchUrl(cfg.baseKind, cfg.category, false);
    }
    return getBuildingIsoArtUrl(cfg.baseKind, effLevel, cfg.category);
}

export function clearKitbashRenderCache() {
    oilRenderCache.clear();
    deskRenderCache.clear();
    imageLoadCache.clear();
}

function getCanvasEnvironment(customDoc = null) {
    const doc = customDoc || (typeof globalThis !== 'undefined' ? globalThis.document : null);
    if (!doc || typeof doc.createElement !== 'function') return null;
    const probe = doc.createElement('canvas');
    if (!probe || typeof probe.getContext !== 'function') return null;
    try {
        const ctx = probe.getContext('2d');
        if (!ctx) return null;
    } catch {
        return null;
    }
    return { doc };
}

function loadImageElement(url, { ImageCtor = null } = {}) {
    if (!url) return Promise.resolve(null);
    if (imageLoadCache.has(url)) return imageLoadCache.get(url);
    const Img = ImageCtor || (typeof globalThis !== 'undefined' ? globalThis.Image : null);
    if (typeof Img !== 'function') return Promise.resolve(null);
    const p = new Promise((resolve) => {
        try {
            const img = new Img();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        } catch {
            resolve(null);
        }
    });
    imageLoadCache.set(url, p);
    return p;
}

// 厚涂油画笔触绘制原语：叠层干湿笔触、阴影底色与粗颗粒高光，杜绝纯平矢量卡通线条
function paintImpastoDab(ctx, x, y, rx, ry, angle, color, alpha = 0.85) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(1, rx), Math.max(0.8, ry), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function paintBrushStroke(ctx, x1, y1, x2, y2, width, color, alpha = 0.88, rand = Math.random) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(3, Math.ceil(dist / Math.max(1.5, width * 0.45)));
    const angle = Math.atan2(dy, dx);
    for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const jitterX = (rand() - 0.5) * width * 0.35;
        const jitterY = (rand() - 0.5) * width * 0.35;
        const rx = width * (0.55 + rand() * 0.32);
        const ry = width * (0.34 + rand() * 0.25);
        paintImpastoDab(ctx, x1 + dx * t + jitterX, y1 + dy * t + jitterY, rx, ry, angle + (rand() - 0.5) * 0.25, color, alpha * (0.72 + rand() * 0.28));
    }
}

function paintSoftGlow(ctx, x, y, radius, innerColor, outerColor = 'rgba(0,0,0,0)') {
    ctx.save();
    const grad = ctx.createRadialGradient(x, y, radius * 0.08, x, y, Math.max(2, radius));
    grad.addColorStop(0, innerColor);
    grad.addColorStop(1, outerColor);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2, radius), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function paintImpastoProp(ctx, propId, anchor, size, tintProfile, rand) {
    const cx = anchor.x * size;
    const cy = anchor.y * size;
    const u = (size / 256) * (anchor.scale || 1);

    ctx.save();
    switch (propId) {
        case 'neon_tubes': {
            const glow = tintProfile.id === 'amber_magenta' ? 'rgba(232, 92, 168, 0.58)' : 'rgba(116, 186, 232, 0.52)';
            const tube = tintProfile.id === 'amber_magenta' ? '#f3b2d4' : '#c6e5fa';
            paintSoftGlow(ctx, cx, cy, 28 * u, glow);
            paintBrushStroke(ctx, cx - 18 * u, cy - 6 * u, cx + 16 * u, cy + 2 * u, 4.2 * u, '#1c2028', 0.82, rand);
            paintBrushStroke(ctx, cx - 16 * u, cy - 5 * u, cx + 14 * u, cy + 2 * u, 2.6 * u, tube, 0.94, rand);
            paintBrushStroke(ctx, cx - 10 * u, cy + 3 * u, cx + 8 * u, cy + 7 * u, 2.2 * u, '#e8a87c', 0.85, rand);
            break;
        }
        case 'roof_megaphone': {
            paintBrushStroke(ctx, cx, cy + 12 * u, cx, cy - 6 * u, 3.2 * u, '#2c333c', 0.92, rand);
            paintImpastoDab(ctx, cx + 7 * u, cy - 8 * u, 8 * u, 5 * u, -0.35, '#4c5662', 0.94);
            paintImpastoDab(ctx, cx + 11 * u, cy - 10 * u, 4.5 * u, 5.5 * u, -0.35, '#8c99a8', 0.85);
            paintImpastoDab(ctx, cx - 7 * u, cy - 5 * u, 6.5 * u, 4.2 * u, 0.4, '#3d4550', 0.9);
            break;
        }
        case 'warm_window_glow': {
            paintSoftGlow(ctx, cx, cy, 26 * u, 'rgba(238, 174, 96, 0.55)');
            paintImpastoDab(ctx, cx, cy, 10 * u, 12 * u, 0.12, '#3a2b20', 0.72);
            paintImpastoDab(ctx, cx, cy - 1 * u, 7.5 * u, 9.5 * u, 0.12, '#e6b268', 0.86);
            paintImpastoDab(ctx, cx - 1 * u, cy - 2 * u, 4.5 * u, 6 * u, 0.12, '#f8deb0', 0.82);
            break;
        }
        case 'chimney_plume': {
            paintBrushStroke(ctx, cx - 4 * u, cy + 10 * u, cx - 4 * u, cy - 8 * u, 5.5 * u, '#2d3138', 0.94, rand);
            paintBrushStroke(ctx, cx - 3 * u, cy + 8 * u, cx - 3 * u, cy - 8 * u, 2.4 * u, '#565d66', 0.72, rand);
            for (let i = 0; i < 6; i += 1) {
                paintImpastoDab(
                    ctx,
                    cx - 2 * u + i * 5.2 * u + (rand() - 0.5) * 4 * u,
                    cy - 12 * u - i * 5.8 * u,
                    (7 + i * 2.4) * u,
                    (4.5 + i * 1.6) * u,
                    -0.3 + rand() * 0.5,
                    i % 2 === 0 ? '#747c86' : '#a8b0ba',
                    0.34 - i * 0.04,
                );
            }
            break;
        }
        case 'red_cross_flag': {
            paintBrushStroke(ctx, cx - 6 * u, cy + 12 * u, cx - 6 * u, cy - 18 * u, 2.4 * u, '#3b424c', 0.94, rand);
            paintImpastoDab(ctx, cx + 6 * u, cy - 12 * u, 11 * u, 7 * u, -0.08, '#cfd6de', 0.92);
            paintBrushStroke(ctx, cx + 6 * u, cy - 16 * u, cx + 6 * u, cy - 8 * u, 2.4 * u, '#a83c38', 0.92, rand);
            paintBrushStroke(ctx, cx + 1.5 * u, cy - 12 * u, cx + 10.5 * u, cy - 12 * u, 2.4 * u, '#a83c38', 0.92, rand);
            break;
        }
        case 'climbing_vines': {
            for (let i = 0; i < 14; i += 1) {
                const vx = cx + (rand() - 0.5) * 32 * u;
                const vy = cy + (rand() - 0.5) * 26 * u;
                paintImpastoDab(ctx, vx, vy, (4 + rand() * 4) * u, (2.5 + rand() * 2.5) * u, rand() * Math.PI, i % 3 === 0 ? '#304736' : (i % 3 === 1 ? '#4d6c52' : '#738e6c'), 0.84);
            }
            break;
        }
        case 'tavern_barrel_sign': {
            paintBrushStroke(ctx, cx - 10 * u, cy - 12 * u, cx + 6 * u, cy - 12 * u, 2.4 * u, '#2a2e34', 0.9, rand);
            paintImpastoDab(ctx, cx + 2 * u, cy - 2 * u, 7.5 * u, 9 * u, 0.05, '#594232', 0.92);
            paintBrushStroke(ctx, cx - 4 * u, cy - 5 * u, cx + 8 * u, cy - 5 * u, 1.8 * u, '#2a2e34', 0.88, rand);
            paintBrushStroke(ctx, cx - 4 * u, cy + 2 * u, cx + 8 * u, cy + 2 * u, 1.8 * u, '#2a2e34', 0.88, rand);
            paintSoftGlow(ctx, cx + 2 * u, cy - 2 * u, 14 * u, 'rgba(226, 168, 98, 0.34)');
            break;
        }
        case 'sandbag_emplacement': {
            for (let row = 0; row < 2; row += 1) {
                for (let col = 0; col < 5; col += 1) {
                    const sx = cx - 16 * u + col * 8 * u + row * 3 * u;
                    const sy = cy + 4 * u - row * 5.2 * u + Math.sin(col * 0.8) * 2.5 * u;
                    paintImpastoDab(ctx, sx, sy, 5.4 * u, 3.2 * u, 0.18, row === 0 ? '#5c584e' : '#7c7669', 0.9);
                }
            }
            break;
        }
        case 'solar_panels': {
            paintImpastoDab(ctx, cx, cy, 18 * u, 9 * u, -0.35, '#1c2838', 0.92);
            paintImpastoDab(ctx, cx, cy - 1 * u, 16 * u, 7.2 * u, -0.35, '#345274', 0.86);
            paintBrushStroke(ctx, cx - 12 * u, cy + 3 * u, cx + 12 * u, cy - 5 * u, 1.4 * u, '#8db2d6', 0.72, rand);
            paintBrushStroke(ctx, cx - 4 * u, cy - 6 * u, cx + 2 * u, cy + 5 * u, 1.2 * u, '#8db2d6', 0.68, rand);
            break;
        }
        case 'radar_dish': {
            paintBrushStroke(ctx, cx, cy + 12 * u, cx, cy - 2 * u, 3 * u, '#343c46', 0.92, rand);
            paintImpastoDab(ctx, cx + 4 * u, cy - 8 * u, 12 * u, 7.5 * u, -0.58, '#8a95a3', 0.92);
            paintImpastoDab(ctx, cx + 6 * u, cy - 9 * u, 9 * u, 5 * u, -0.58, '#c0cad6', 0.78);
            paintBrushStroke(ctx, cx + 4 * u, cy - 8 * u, cx + 13 * u, cy - 15 * u, 1.8 * u, '#2a3038', 0.9, rand);
            break;
        }
        case 'crane_arm': {
            paintBrushStroke(ctx, cx - 10 * u, cy + 10 * u, cx + 4 * u, cy - 16 * u, 4 * u, '#4a525c', 0.92, rand);
            paintBrushStroke(ctx, cx + 4 * u, cy - 16 * u, cx + 22 * u, cy - 8 * u, 3.2 * u, '#78828e', 0.9, rand);
            paintBrushStroke(ctx, cx + 20 * u, cy - 8 * u, cx + 20 * u, cy + 8 * u, 1.6 * u, '#2b3038', 0.85, rand);
            paintImpastoDab(ctx, cx + 20 * u, cy + 10 * u, 4 * u, 4 * u, 0, '#965c42', 0.9);
            break;
        }
        case 'graffiti_board': {
            paintImpastoDab(ctx, cx, cy, 14 * u, 8 * u, 0.12, '#3a342e', 0.92);
            paintImpastoDab(ctx, cx, cy, 12.5 * u, 6.5 * u, 0.12, '#595047', 0.86);
            paintBrushStroke(ctx, cx - 8 * u, cy - 1 * u, cx + 7 * u, cy + 1 * u, 2.2 * u, '#d4dce6', 0.85, rand);
            paintBrushStroke(ctx, cx - 6 * u, cy + 3 * u, cx + 4 * u, cy + 3 * u, 1.8 * u, tintProfile.accentHex, 0.82, rand);
            break;
        }
        case 'quilt_soundproof': {
            paintImpastoDab(ctx, cx, cy, 13 * u, 11 * u, 0.1, '#4c545e', 0.9);
            paintImpastoDab(ctx, cx + 1 * u, cy, 11 * u, 9 * u, 0.1, '#6c7582', 0.82);
            for (let i = -1; i <= 1; i += 1) {
                paintBrushStroke(ctx, cx - 9 * u, cy + i * 4 * u, cx + 9 * u, cy + i * 4 * u + 2 * u, 1.3 * u, '#2c323a', 0.65, rand);
            }
            break;
        }
        case 'fairy_string_lights': {
            paintBrushStroke(ctx, cx - 22 * u, cy - 6 * u, cx + 22 * u, cy + 4 * u, 1.4 * u, '#262b33', 0.8, rand);
            const colors = ['#f2d28b', '#9ac4eb', '#e298b2', '#b8dfad'];
            for (let i = 0; i < 6; i += 1) {
                const t = i / 5;
                const lx = cx - 20 * u + t * 40 * u;
                const ly = cy - 5 * u + t * 9 * u + Math.sin(t * Math.PI) * 5 * u;
                paintSoftGlow(ctx, lx, ly, 7.5 * u, `${colors[i % colors.length]}88`);
                paintImpastoDab(ctx, lx, ly, 2.2 * u, 2.2 * u, 0, colors[i % colors.length], 0.96);
            }
            break;
        }
        case 'water_tower_tank': {
            paintBrushStroke(ctx, cx - 7 * u, cy + 12 * u, cx - 4 * u, cy, 2.4 * u, '#343b44', 0.9, rand);
            paintBrushStroke(ctx, cx + 7 * u, cy + 12 * u, cx + 4 * u, cy, 2.4 * u, '#343b44', 0.9, rand);
            paintImpastoDab(ctx, cx, cy - 6 * u, 11 * u, 9 * u, 0, '#5a6672', 0.94);
            paintImpastoDab(ctx, cx - 2 * u, cy - 8 * u, 7 * u, 5 * u, -0.2, '#8898a8', 0.72);
            break;
        }
        case 'antenna_array': {
            paintBrushStroke(ctx, cx, cy + 12 * u, cx, cy - 22 * u, 2.4 * u, '#3a424d', 0.94, rand);
            for (let i = 0; i < 3; i += 1) {
                const ay = cy - 6 * u - i * 6.5 * u;
                const span = (12 - i * 2.8) * u;
                paintBrushStroke(ctx, cx - span, ay, cx + span, ay - 2 * u, 1.6 * u, '#8694a4', 0.88, rand);
            }
            paintSoftGlow(ctx, cx, cy - 22 * u, 7 * u, 'rgba(218, 76, 76, 0.75)');
            break;
        }
        case 'searchlight_beam': {
            ctx.save();
            const grad = ctx.createLinearGradient(cx, cy, cx + 46 * u, cy - 34 * u);
            grad.addColorStop(0, 'rgba(222, 236, 250, 0.42)');
            grad.addColorStop(1, 'rgba(222, 236, 250, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + 42 * u, cy - 42 * u);
            ctx.lineTo(cx + 54 * u, cy - 18 * u);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            paintImpastoDab(ctx, cx, cy, 5.5 * u, 4.5 * u, -0.4, '#434c57', 0.94);
            paintSoftGlow(ctx, cx + 3 * u, cy - 2 * u, 9 * u, 'rgba(232, 242, 252, 0.65)');
            break;
        }
        case 'pa_speakers': {
            for (const dx of [-8 * u, 8 * u]) {
                paintImpastoDab(ctx, cx + dx, cy, 5.5 * u, 8 * u, 0.08, '#232830', 0.94);
                paintImpastoDab(ctx, cx + dx, cy - 2.5 * u, 2.8 * u, 2.8 * u, 0, '#5a6472', 0.86);
                paintImpastoDab(ctx, cx + dx, cy + 2.8 * u, 3.2 * u, 3.2 * u, 0, '#4a5360', 0.86);
            }
            break;
        }
        case 'barbed_wire': {
            paintBrushStroke(ctx, cx - 20 * u, cy + 2 * u, cx + 20 * u, cy - 4 * u, 1.5 * u, '#2f353e', 0.85, rand);
            for (let i = 0; i < 6; i += 1) {
                const wx = cx - 16 * u + i * 6.5 * u;
                const wy = cy + 1 * u - i * 1 * u;
                paintImpastoDab(ctx, wx, wy, 3.2 * u, 4.5 * u, 0.5, '#7e8894', 0.62);
            }
            break;
        }
        case 'oil_drum_fire': {
            paintImpastoDab(ctx, cx, cy + 4 * u, 6.5 * u, 8 * u, 0, '#3d444d', 0.94);
            paintSoftGlow(ctx, cx, cy - 5 * u, 20 * u, 'rgba(234, 146, 72, 0.56)');
            paintImpastoDab(ctx, cx, cy - 4 * u, 5 * u, 6.5 * u, 0.1, '#d9783e', 0.88);
            paintImpastoDab(ctx, cx - 1 * u, cy - 5 * u, 2.8 * u, 4.2 * u, -0.1, '#f5d288', 0.9);
            break;
        }
        case 'tarp_canopy': {
            paintImpastoDab(ctx, cx, cy - 6 * u, 18 * u, 7.5 * u, 0.24, '#465462', 0.9);
            paintImpastoDab(ctx, cx - 1 * u, cy - 7 * u, 15 * u, 5.2 * u, 0.24, '#6d7d8c', 0.72);
            paintBrushStroke(ctx, cx - 14 * u, cy - 8 * u, cx - 14 * u, cy + 8 * u, 2 * u, '#2a3038', 0.88, rand);
            paintBrushStroke(ctx, cx + 14 * u, cy - 2 * u, cx + 14 * u, cy + 12 * u, 2 * u, '#2a3038', 0.88, rand);
            break;
        }
        case 'crate_stack': {
            const boxes = [
                { dx: -7, dy: 4, rx: 6.5, ry: 5.5, c: '#5b5247' },
                { dx: 6, dy: 5, rx: 6.5, ry: 5.5, c: '#4d463e' },
                { dx: -1, dy: -4, rx: 6, ry: 5, c: '#706659' },
            ];
            for (const b of boxes) {
                paintImpastoDab(ctx, cx + b.dx * u, cy + b.dy * u, b.rx * u, b.ry * u, 0.08, b.c, 0.92);
                paintBrushStroke(ctx, cx + (b.dx - 4) * u, cy + (b.dy - 2) * u, cx + (b.dx + 4) * u, cy + (b.dy + 2) * u, 1.2 * u, '#2b2824', 0.7, rand);
            }
            break;
        }
        case 'pipe_manifold': {
            paintBrushStroke(ctx, cx - 14 * u, cy - 6 * u, cx + 14 * u, cy + 4 * u, 3.6 * u, '#4d5662', 0.92, rand);
            paintBrushStroke(ctx, cx - 12 * u, cy + 2 * u, cx + 12 * u, cy + 10 * u, 3 * u, '#6f7986', 0.86, rand);
            paintImpastoDab(ctx, cx, cy, 4.5 * u, 4.5 * u, 0, '#8c5642', 0.88);
            break;
        }
        case 'wind_turbine': {
            paintBrushStroke(ctx, cx, cy + 14 * u, cx, cy - 14 * u, 2.8 * u, '#525b66', 0.94, rand);
            for (let i = 0; i < 3; i += 1) {
                const a = (i * Math.PI * 2) / 3 - 0.4;
                paintBrushStroke(ctx, cx, cy - 14 * u, cx + Math.cos(a) * 14 * u, cy - 14 * u + Math.sin(a) * 14 * u, 2.4 * u, '#bcc6d2', 0.9, rand);
            }
            break;
        }
        case 'hanging_lanterns': {
            for (const dx of [-9 * u, 9 * u]) {
                paintBrushStroke(ctx, cx + dx, cy - 11 * u, cx + dx, cy - 3 * u, 1.4 * u, '#292e36', 0.88, rand);
                paintSoftGlow(ctx, cx + dx, cy, 11 * u, 'rgba(232, 184, 112, 0.52)');
                paintImpastoDab(ctx, cx + dx, cy, 3.2 * u, 4.2 * u, 0, '#f2d49c', 0.92);
            }
            break;
        }
        case 'biohazard_stencil': {
            paintImpastoDab(ctx, cx, cy, 10 * u, 9 * u, 0.14, '#242930', 0.82);
            paintImpastoDab(ctx, cx, cy, 7.5 * u, 6.8 * u, 0.14, '#b88848', 0.82);
            paintImpastoDab(ctx, cx, cy, 3 * u, 3 * u, 0, '#242930', 0.9);
            break;
        }
        case 'herb_planters': {
            paintImpastoDab(ctx, cx, cy + 4 * u, 15 * u, 6 * u, 0.12, '#4a433b', 0.92);
            for (let i = 0; i < 8; i += 1) {
                paintImpastoDab(ctx, cx - 10 * u + i * 3 * u, cy - 1 * u + (rand() - 0.5) * 3 * u, 3.5 * u, 4 * u, rand(), i % 2 === 0 ? '#4d7356' : '#7ea278', 0.88);
            }
            break;
        }
        case 'steel_shutters': {
            paintImpastoDab(ctx, cx, cy, 12 * u, 13 * u, 0.08, '#38414c', 0.94);
            for (let i = -3; i <= 3; i += 1) {
                paintBrushStroke(ctx, cx - 10 * u, cy + i * 3.4 * u, cx + 10 * u, cy + i * 3.4 * u + 1 * u, 1.3 * u, '#6b7786', 0.78, rand);
            }
            break;
        }
        default:
            break;
    }
    ctx.restore();
}

// Level A：异步油画分层合成器（带缓存与无 Canvas 降级）
export async function renderKitbashOilDataUrl(blueprint, options = {}) {
    const spec = resolveKitbashVisualSpec(blueprint);
    const cacheKey = computeKitbashVisualHash(blueprint);
    if (!options.bypassCache && oilRenderCache.has(cacheKey)) {
        return oilRenderCache.get(cacheKey);
    }

    const fallbackUrl = getKitbashShellFallbackUrl(blueprint, { viewMode: 'oil', level: spec.level });
    const env = getCanvasEnvironment(options.document || null);
    if (!env) {
        return fallbackUrl;
    }

    const img = await loadImageElement(fallbackUrl, { ImageCtor: options.Image || null });
    if (!img || !(img.naturalWidth || img.width)) {
        return fallbackUrl;
    }

    const size = Math.max(128, Math.min(384, Number(options.size) || 256));
    const canvas = env.doc.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackUrl;

    try {
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);

        // 色温厚涂罩染（仅作用于非透明底座区域，保持外部透明通道干净）
        const tintProfile = spec.tintProfile;
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        const grad = ctx.createLinearGradient(0, 0, size, size);
        grad.addColorStop(0, tintProfile.highlightColor);
        grad.addColorStop(0.5, tintProfile.glazeColor);
        grad.addColorStop(1, tintProfile.shadowColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        ctx.restore();

        // 按校准锚点叠加主题油画挂件（先 yard/facade/door，最后 roof，遵循近远景层次）
        const rand = createSeededRandom(cacheKey);
        const slotOrder = { roof: 3, facade: 1, door: 2, yard: 4 };
        const sortedProps = [...spec.props].sort((a, b) => {
            const sa = slotOrder[KITBASH_PROP_CATALOG[a]?.slot] || 2;
            const sb = slotOrder[KITBASH_PROP_CATALOG[b]?.slot] || 2;
            return sa - sb;
        });
        const slotUsage = { roof: 0, facade: 0, door: 0, yard: 0 };
        for (const propId of sortedProps) {
            const meta = KITBASH_PROP_CATALOG[propId];
            if (!meta) continue;
            const baseAnchor = spec.shellConfig.anchors[meta.slot] || spec.shellConfig.anchors.facade;
            const idx = slotUsage[meta.slot] || 0;
            slotUsage[meta.slot] = idx + 1;
            const offset = idx === 0 ? 0 : (idx % 2 === 1 ? 1 : -1) * Math.ceil(idx / 2) * 0.085;
            const anchor = {
                x: Math.max(0.14, Math.min(0.86, baseAnchor.x + offset)),
                y: Math.max(0.14, Math.min(0.86, baseAnchor.y + (idx > 0 ? 0.025 : 0))),
                scale: baseAnchor.scale * (idx > 0 ? 0.88 : 1),
            };
            paintImpastoProp(ctx, propId, anchor, size, tintProfile, rand);
        }

        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl && dataUrl.startsWith('data:image/')) {
            oilRenderCache.set(cacheKey, dataUrl);
            return dataUrl;
        }
        return fallbackUrl;
    } catch {
        return fallbackUrl;
    }
}

// Level B 纯像素算子：灰度化 + 3×3 Sobel 边缘提取 + 炭笔纸纹对比映射（白底透明化，供 mix-blend-mode: multiply 融入牛皮纸）
export function applyCharcoalSobelFilter(rgbaData, width, height, {
    edgeGain = 1.45,
    darkFillGain = 0.28,
    threshold = 34,
    inkRgb = [36, 33, 30],
} = {}) {
    const w = Math.max(1, Math.floor(Number(width) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const expectedLen = w * h * 4;
    if (!rgbaData || rgbaData.length < expectedLen) {
        return new Uint8ClampedArray(expectedLen);
    }

    const lum = new Float32Array(w * h);
    const alphaIn = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < w * h; i += 1, p += 4) {
        const a = rgbaData[p + 3];
        alphaIn[i] = a;
        if (a < 12) {
            lum[i] = 255;
        } else {
            lum[i] = 0.299 * rgbaData[p] + 0.587 * rgbaData[p + 1] + 0.114 * rgbaData[p + 2];
        }
    }

    const out = new Uint8ClampedArray(expectedLen);
    const [inkR, inkG, inkB] = inkRgb;

    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const idx = y * w + x;
            const p = idx * 4;
            const a = alphaIn[idx];
            if (a < 12) {
                out[p] = 0;
                out[p + 1] = 0;
                out[p + 2] = 0;
                out[p + 3] = 0;
                continue;
            }

            let gx = 0;
            let gy = 0;
            if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
                const tl = lum[(y - 1) * w + (x - 1)];
                const tc = lum[(y - 1) * w + x];
                const tr = lum[(y - 1) * w + (x + 1)];
                const ml = lum[y * w + (x - 1)];
                const mr = lum[y * w + (x + 1)];
                const bl = lum[(y + 1) * w + (x - 1)];
                const bc = lum[(y + 1) * w + x];
                const br = lum[(y + 1) * w + (x + 1)];
                gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
                gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
            }
            const mag = Math.min(255, Math.hypot(gx, gy) * 0.35 * edgeGain);
            const shade = Math.max(0, 255 - lum[idx]) * darkFillGain;
            // 确定性炭笔纸纹颗粒调制（无需随机数，保证缓存输出稳定）
            const grain = ((((x * 73856093) ^ (y * 19349663)) & 31) / 31 - 0.5) * 26;
            const rawStrength = mag + shade + grain;

            if (rawStrength <= threshold) {
                // 亮部/白底完全透明化，防止牛皮纸地图上出现灰白底块
                out[p] = 0;
                out[p + 1] = 0;
                out[p + 2] = 0;
                out[p + 3] = 0;
            } else {
                const norm = Math.min(1, (rawStrength - threshold) / (255 - threshold));
                const charcoalAlpha = Math.round(Math.min(255, norm * 238) * (a / 255));
                out[p] = inkR;
                out[p + 1] = inkG;
                out[p + 2] = inkB;
                out[p + 3] = charcoalAlpha;
            }
        }
    }
    return out;
}

// Level B：实时炭笔布防图滤镜合成器（按 blueprint.id + hash(visualSpec) 缓存）
export async function renderKitbashDeskSketchDataUrl(blueprint, options = {}) {
    const cacheKey = `desk:${computeKitbashVisualHash(blueprint)}`;
    if (!options.bypassCache && deskRenderCache.has(cacheKey)) {
        return deskRenderCache.get(cacheKey);
    }

    const fallbackDeskUrl = getKitbashShellFallbackUrl(blueprint, { viewMode: 'desk' });
    const env = getCanvasEnvironment(options.document || null);
    if (!env) {
        return fallbackDeskUrl;
    }

    const oilUrl = await renderKitbashOilDataUrl(blueprint, options);
    const img = await loadImageElement(oilUrl, { ImageCtor: options.Image || null });
    if (!img || !(img.naturalWidth || img.width)) {
        return fallbackDeskUrl;
    }

    const size = Math.max(128, Math.min(384, Number(options.size) || 256));
    const canvas = env.doc.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackDeskUrl;

    try {
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        const imageData = ctx.getImageData(0, 0, size, size);
        const filtered = applyCharcoalSobelFilter(imageData.data, size, size, options.filterOptions || {});
        imageData.data.set(filtered);
        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl && dataUrl.startsWith('data:image/')) {
            deskRenderCache.set(cacheKey, dataUrl);
            return dataUrl;
        }
        return fallbackDeskUrl;
    } catch {
        return fallbackDeskUrl;
    }
}

function formatResourceCostMap(costObj) {
    if (!costObj || typeof costObj !== 'object') return '待核算';
    const labels = {
        food_raw: '生鲜食材',
        food: '口粮',
        water: '净水',
        wood: '木材',
        scrap: '废铁',
        medicine: '药品',
        meds: '药品',
        power: '电力',
        fuel: '燃料',
        ration: '军粮',
        alloy: '精炼钢材',
        component: '精密零件',
        chemical: '化工药剂',
        core_cell: '能源核',
        scrip: '信用券',
    };
    const parts = Object.entries(costObj)
        .filter(([, val]) => Number(val) > 0)
        .map(([k, val]) => `${labels[k] || k} ×${Number(val)}`);
    return parts.length ? parts.join(' · ') : '零耗材';
}

function normalizeAtomList(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
            return String(item.label || item.summary || item.desc || item.description || item.name || item.kind || '').trim();
        }
        return '';
    }).filter(Boolean);
}

function dedupeStrings(list) {
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        const clean = String(raw || '').trim();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        out.push(clean);
    }
    return out;
}

function classifyCompiledAtoms(bp, balanceReport) {
    const benefitItems = [];
    const drawbackItems = [];

    if (Array.isArray(balanceReport?.breakdown) && balanceReport.breakdown.length > 0) {
        for (const item of balanceReport.breakdown) {
            if (!item || typeof item !== 'object') continue;
            const text = String(item.description || item.label || item.summary || '').trim();
            if (!text) continue;
            if (item.polarity === 'drawback') drawbackItems.push(text);
            else benefitItems.push(text);
        }
    }

    if (Array.isArray(bp?.atoms) && bp.atoms.length > 0) {
        const descs = Array.isArray(bp.atomDescriptions) ? bp.atomDescriptions : [];
        for (let i = 0; i < bp.atoms.length; i += 1) {
            const atom = bp.atoms[i];
            if (!atom || typeof atom !== 'object') continue;
            let polarity = atom.polarity;
            if (polarity !== 'benefit' && polarity !== 'drawback') {
                try {
                    polarity = computeAtomScore(atom).polarity;
                } catch {
                    polarity = 'benefit';
                }
            }
            const desc = String(atom.description || atom.label || descs[i] || '').trim() || describeAtomEntry(atom);
            if (!desc) continue;
            if (polarity === 'drawback') drawbackItems.push(desc);
            else benefitItems.push(desc);
        }
    }

    return { benefitItems, drawbackItems };
}

function formatArchiveHoursText(bp, balanceReport) {
    const explicitHours = balanceReport?.workHours
        ?? balanceReport?.buildHours
        ?? bp.workHours
        ?? bp.buildHours
        ?? (Array.isArray(bp.levels) && bp.levels[0]?.workHours)
        ?? null;
    if (explicitHours != null && Number.isFinite(Number(explicitHours)) && Number(explicitHours) > 0) {
        return `${Number(explicitHours)} 工时`;
    }

    const buildDays = Number(balanceReport?.buildDays ?? bp.buildDays ?? (Array.isArray(bp.levels) ? bp.levels[0]?.buildDays : 0)) || 0;
    const workSlots = Number(balanceReport?.workSlots ?? bp.workSlots ?? (Array.isArray(bp.levels) ? bp.levels[0]?.workerSlots : 0)) || 0;

    if (buildDays > 0 && workSlots > 0) {
        return `${buildDays} 天（${buildDays * 24} 工时 · ${workSlots} 工位）`;
    }
    if (buildDays > 0) {
        return `${buildDays} 天（${buildDays * 24} 工时）`;
    }
    if (workSlots > 0) {
        return `${workSlots} 时段（${workSlots * 6} 工时）`;
    }
    if (bp.kind === 'custom_mod') {
        return '1 时段（6 工时 · 即时改装）';
    }
    return '1 时段（6 工时）';
}

// Level C：牛皮纸 × 冷灰工程蓝图档案卡 HTML
export function renderBlueprintArchiveCardHtml(blueprint, { showApprovalActions = false, balanceReport = null } = {}) {
    const bp = blueprint && typeof blueprint === 'object' ? blueprint : {};
    const spec = resolveKitbashVisualSpec(bp);
    const bpId = String(bp.id || bp.blueprintId || `bp_${hashString32(bp.name || spec.shell)}`);
    const bpName = String(bp.name || bp.title || spec.shellConfig.label || '未命名自研建筑');
    const drafter = String(bp.proposerName || bp.proposedBy || bp.drafter || bp.author || bp.createdBy || '营地工程组');
    const bornDay = bp.createdDay ?? bp.bornDay ?? bp.day ?? '—';
    const summary = String(bp.description || bp.desc || bp.summary || '由幸存者按营地实情手绘起草的自研建筑蓝图。');
    const oilFallback = getKitbashShellFallbackUrl(bp, { viewMode: 'oil', level: spec.level });
    const deskFallback = getKitbashShellFallbackUrl(bp, { viewMode: 'desk', level: spec.level });
    const visualHash = computeKitbashVisualHash(bp);

    const atomClassified = classifyCompiledAtoms(bp, balanceReport);
    const benefits = dedupeStrings([
        ...normalizeAtomList(bp.benefits),
        ...normalizeAtomList(bp.positiveAtoms),
        ...normalizeAtomList(bp.effects),
        ...normalizeAtomList(balanceReport?.benefits),
        ...normalizeAtomList(balanceReport?.benefitBreakdown),
        ...atomClassified.benefitItems,
    ]);
    const sideEffects = dedupeStrings([
        ...normalizeAtomList(bp.sideEffects),
        ...normalizeAtomList(bp.drawbacks),
        ...normalizeAtomList(bp.penalties),
        ...normalizeAtomList(bp.constraints),
        ...normalizeAtomList(balanceReport?.sideEffects),
        ...normalizeAtomList(balanceReport?.drawbackBreakdown),
        ...normalizeAtomList(balanceReport?.autoAddedDrawbacks),
        ...normalizeAtomList(balanceReport?.warnings),
        ...atomClassified.drawbackItems,
    ]);

    const resolvedCost = balanceReport?.cost
        || balanceReport?.buildCost
        || bp.cost
        || bp.buildCost
        || (Array.isArray(bp.levels) && bp.levels[0]?.cost)
        || null;
    const costText = formatResourceCostMap(resolvedCost);
    const hoursText = formatArchiveHoursText(bp, balanceReport);
    const rawScore = balanceReport?.score ?? balanceReport?.netScore ?? bp.balance?.netScore ?? null;
    const balanceScore = rawScore != null ? `评分 ${escapeHtml(String(rawScore))}` : '';
    const propLabels = spec.props.map((id) => KITBASH_PROP_CATALOG[id]?.label || id);

    return `
<article class="igs-kb-archive-card" data-blueprint-card="1" data-blueprint-id="${escapeHtml(bpId)}" data-visual-hash="${escapeHtml(visualHash)}" style="background:linear-gradient(168deg,rgba(26,31,38,0.92),rgba(17,21,27,0.96));color:#dce3ec;border-radius:4px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;box-shadow:0 14px 32px rgba(0,0,0,0.52);">
  <header class="igs-kb-card-head" style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
    <div style="min-width:0;">
      <div class="igs-kb-card-eyebrow" style="font-size:10.5px;letter-spacing:0.12em;color:#93a4b8;">工程蓝图档案 · ${escapeHtml(spec.shellConfig.label)} · ${escapeHtml(spec.tintProfile.label)}</div>
      <h4 class="igs-kb-card-title" style="margin:3px 0 0;font-size:15px;font-weight:700;color:#eef3f9;">${escapeHtml(bpName)}</h4>
    </div>
    <div class="igs-kb-card-meta" style="text-align:right;font-size:11px;color:#aeb9c7;flex-shrink:0;">
      <div>起草人：<strong>${escapeHtml(drafter)}</strong></div>
      <div>诞生：第 ${escapeHtml(String(bornDay))} 天${balanceScore ? ` · ${balanceScore}` : ''}</div>
    </div>
  </header>
  <div class="igs-kb-preview-row" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
    <figure class="igs-kb-preview-slot" data-preview-mode="oil" style="margin:0;padding:8px;border-radius:3px;background:rgba(12,16,22,0.82);display:flex;flex-direction:column;align-items:center;gap:4px;">
      <img class="igs-kb-preview-img" data-kitbash-oil-img="${escapeHtml(bpId)}" src="${escapeHtml(oilFallback)}" alt="${escapeHtml(bpName)} 油画实景预览" style="width:92px;height:92px;object-fit:contain;display:block;" />
      <figcaption style="font-size:10.5px;color:#9aa8b8;">油画实景（Oil）</figcaption>
    </figure>
    <figure class="igs-kb-preview-slot" data-preview-mode="desk" style="margin:0;padding:8px;border-radius:3px;background:linear-gradient(155deg,#d8cbb4,#c5b498);display:flex;flex-direction:column;align-items:center;gap:4px;">
      <img class="igs-kb-preview-img" data-kitbash-desk-img="${escapeHtml(bpId)}" src="${escapeHtml(deskFallback)}" alt="${escapeHtml(bpName)} 牛皮纸炭笔草图预览" style="width:92px;height:92px;object-fit:contain;display:block;mix-blend-mode:multiply;" />
      <figcaption style="font-size:10.5px;color:#3d352a;font-weight:600;">布防草图（Desk）</figcaption>
    </figure>
  </div>
  <p class="igs-kb-card-desc" style="margin:0;font-size:12px;line-height:1.55;color:#c2ccd8;">${escapeHtml(summary)}</p>
  ${propLabels.length ? `<div class="igs-kb-prop-tags" style="display:flex;flex-wrap:wrap;gap:5px;">${propLabels.map((lbl) => `<span class="igs-kb-prop-tag" style="padding:2px 7px;border-radius:3px;background:rgba(52,63,78,0.68);color:#d3dde8;font-size:11px;">${escapeHtml(lbl)}</span>`).join('')}</div>` : ''}
  <div class="igs-kb-atoms" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11.5px;">
    <section class="igs-kb-benefits" style="padding:8px 10px;border-radius:3px;background:rgba(20,38,32,0.52);">
      <div style="font-weight:700;color:#9cd4b0;margin-bottom:4px;">正收益原子清单</div>
      ${benefits.length ? `<ul style="margin:0;padding-left:16px;display:flex;flex-direction:column;gap:3px;color:#d6e6dc;">${benefits.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : '<div style="color:#8da698;">暂无额外正收益记录</div>'}
    </section>
    <section class="igs-kb-side-effects" style="padding:8px 10px;border-radius:3px;background:rgba(52,24,26,0.52);">
      <div style="font-weight:700;color:#e6a2a0;margin-bottom:4px;">副作用与制约警告</div>
      ${sideEffects.length ? `<ul style="margin:0;padding-left:16px;display:flex;flex-direction:column;gap:3px;color:#eed6d5;">${sideEffects.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : '<div style="color:#b89897;">无显著副作用</div>'}
    </section>
  </div>
  <div class="igs-kb-cost-bar" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:7px 10px;border-radius:3px;background:rgba(12,16,22,0.72);font-size:11.5px;color:#cad4e0;">
    <span>核定造价：<strong>${escapeHtml(costText)}</strong></span>
    <span>核定工时：<strong>${escapeHtml(hoursText)}</strong></span>
  </div>
  ${showApprovalActions ? `
  <footer class="igs-kb-actions" data-blueprint-actions="${escapeHtml(bpId)}" style="display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-top:2px;">
    <button type="button" class="igs-kb-act-btn" data-bp-action="cancel" data-blueprint-id="${escapeHtml(bpId)}" style="padding:5px 12px;border:none;border-radius:3px;background:rgba(48,56,68,0.84);color:#cfd8e3;font-size:12px;font-weight:600;cursor:pointer;">取消</button>
    <button type="button" class="igs-kb-act-btn" data-bp-action="redraft" data-blueprint-id="${escapeHtml(bpId)}" style="padding:5px 12px;border:none;border-radius:3px;background:rgba(56,70,88,0.88);color:#e4edf7;font-size:12px;font-weight:600;cursor:pointer;">重拟</button>
    <button type="button" class="igs-kb-act-btn" data-bp-action="approve" data-primary="1" data-blueprint-id="${escapeHtml(bpId)}" style="padding:5px 14px;border:none;border-radius:3px;background:#dce5f0;color:#111720;font-size:12px;font-weight:700;cursor:pointer;">批准立项</button>
  </footer>
  ` : ''}
</article>
`.trim();
}

function resolveLibraryStorage(customStorage = null) {
    if (customStorage && typeof customStorage.getItem === 'function' && typeof customStorage.setItem === 'function') {
        return customStorage;
    }
    try {
        if (typeof globalThis !== 'undefined' && globalThis.localStorage && typeof globalThis.localStorage.getItem === 'function') {
            return globalThis.localStorage;
        }
    } catch {
        return null;
    }
    return null;
}

export function loadPersonalBlueprintLibrary(storage = null) {
    const store = resolveLibraryStorage(storage);
    if (!store) return [];
    try {
        const raw = store.getItem(KITBASH_LIBRARY_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim());
    } catch {
        return [];
    }
}

export function saveToPersonalBlueprintLibrary(blueprint, storage = null) {
    if (!blueprint || typeof blueprint !== 'object') {
        return { ok: false, reason: 'invalid-blueprint', items: loadPersonalBlueprintLibrary(storage) };
    }
    const id = String(blueprint.id || blueprint.blueprintId || '').trim();
    if (!id) {
        return { ok: false, reason: 'missing-id', items: loadPersonalBlueprintLibrary(storage) };
    }
    const store = resolveLibraryStorage(storage);
    if (!store) {
        return { ok: false, reason: 'storage-unavailable', items: [] };
    }
    const existing = loadPersonalBlueprintLibrary(store);
    const record = {
        ...JSON.parse(JSON.stringify(blueprint)),
        id,
        savedAt: blueprint.savedAt || Date.now(),
    };
    const next = [record, ...existing.filter((item) => item.id !== id)];
    try {
        store.setItem(KITBASH_LIBRARY_STORAGE_KEY, JSON.stringify(next));
        return { ok: true, id, items: next };
    } catch {
        return { ok: false, reason: 'storage-write-failed', items: existing };
    }
}

export function removeFromPersonalBlueprintLibrary(id, storage = null) {
    const cleanId = String(id || '').trim();
    const store = resolveLibraryStorage(storage);
    if (!store) {
        return { ok: false, reason: 'storage-unavailable', removed: false, items: [] };
    }
    const existing = loadPersonalBlueprintLibrary(store);
    const next = existing.filter((item) => item.id !== cleanId);
    const removed = next.length !== existing.length;
    try {
        store.setItem(KITBASH_LIBRARY_STORAGE_KEY, JSON.stringify(next));
        return { ok: true, removed, items: next };
    } catch {
        return { ok: false, reason: 'storage-write-failed', removed: false, items: existing };
    }
}
