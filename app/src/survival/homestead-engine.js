// 末世农牧种养与天灾毁损纯函数引擎（纯函数，无宿主/UI 依赖）。
// 承载于「东侧农牧坡」（及后续玩家拓疆的任何 farm 地貌分区）：
// 1. 废土菜畦：耐旱灰薯 / 变异甘蓝 / 止血苦艾 / 高能甜菜，真实与 10 分钟 = 1 天时钟同步生长，
//    支持浇水、施粪肥、盖防酸棚布、实时成熟收获；
// 2. 废土畜棚：棚鸡 / 灰兔 / 废土山羊，支持投喂、清粪产肥（与农田闭环）、加固防狼护栏、收蛋/奶/肉；
// 3. 残酷末世天灾毁损：酸雨腐蚀无棚布庄稼、寒潮冻毁幼苗、污秽畜棚爆发畜疫、变异腐狼夜袭咬死未设防家畜！

import { applyResourceChange, deductResources, hasEnoughResources } from './camp-engine.js';
import { readMorale } from './morale.js';

export const CROP_CATALOG = Object.freeze([
    {
        id: 'gray_potato',
        name: '耐旱灰薯',
        growSlots: 8, // 2 天（48 小时，现实 16 分钟）
        seedCost: { water: 1 },
        yieldResource: 'food',
        baseYield: 8,
        fertilizedBonus: 4,
        waterNeed: 1,
        acidResilience: 0.45,
        coldResilience: 0.65,
        shortTag: '2天 · 耐旱稳产',
    },
    {
        id: 'mutant_cabbage',
        name: '变异甘蓝',
        growSlots: 12, // 3 天（72 小时，现实 24 分钟）
        seedCost: { water: 2 },
        yieldResource: 'food',
        baseYield: 14,
        fertilizedBonus: 6,
        waterNeed: 2,
        acidResilience: 0.25,
        coldResilience: 0.4,
        shortTag: '3天 · 高产喜水',
    },
    {
        id: 'hemostatic_mugwort',
        name: '止血苦艾',
        growSlots: 10, // 2.5 天（60 小时，现实 20 分钟）
        seedCost: { water: 2 },
        yieldResource: 'medicine',
        baseYield: 4,
        fertilizedBonus: 2,
        waterNeed: 1,
        acidResilience: 0.35,
        coldResilience: 0.5,
        shortTag: '2.5天 · 制止血药',
    },
    {
        id: 'energy_beet',
        name: '高能甜菜',
        growSlots: 16, // 4 天（96 小时，现实 32 分钟）
        seedCost: { water: 2, food: 1 },
        yieldResource: 'food',
        baseYield: 20,
        fertilizedBonus: 8,
        moraleOnHarvest: 4,
        waterNeed: 2,
        acidResilience: 0.15,
        coldResilience: 0.2,
        shortTag: '4天 · 丰收提士气',
    },
]);

export const LIVESTOCK_CATALOG = Object.freeze([
    {
        id: 'coop_chicken',
        name: '废土棚鸡',
        buyCost: { food: 3, wood: 4 },
        maxCount: 4,
        dailyFeed: 1,
        cycleSlots: 4, // 每 1 天（24 小时）产蛋+粪肥
        yieldResource: 'food',
        yieldPerHead: 2,
        manurePerCycle: 2,
        predatorRisk: 0.45,
        shortTag: '24小时 · 产蛋集肥',
    },
    {
        id: 'ash_rabbit',
        name: '灰毛肉兔',
        buyCost: { food: 4, wood: 5 },
        maxCount: 4,
        dailyFeed: 1,
        cycleSlots: 6, // 每 1.5 天（36 小时）
        yieldResource: 'food',
        yieldPerHead: 3,
        manurePerCycle: 2,
        predatorRisk: 0.5,
        shortTag: '36小时 · 肉量充沛',
    },
    {
        id: 'wasteland_goat',
        name: '荒原山羊',
        buyCost: { food: 6, wood: 8, scrap: 3 },
        maxCount: 2,
        dailyFeed: 2,
        cycleSlots: 8, // 每 2 天（48 小时）
        yieldResource: 'food',
        yieldPerHead: 6,
        moraleBonus: 2,
        manurePerCycle: 4,
        predatorRisk: 0.35,
        shortTag: '48小时 · 产奶重肥',
    },
]);

const CROP_BY_ID = new Map(CROP_CATALOG.map((c) => [c.id, c]));
const LIVESTOCK_BY_ID = new Map(LIVESTOCK_CATALOG.map((l) => [l.id, l]));

export function getCropDef(cropId) {
    return CROP_BY_ID.get(cropId) || null;
}

export function getLivestockDef(speciesId) {
    return LIVESTOCK_BY_ID.get(speciesId) || null;
}

function makeDefaultCropBedsForZone(zoneId) {
    const prefix = zoneId === 'farm_slope' ? 'bed' : `bed_${zoneId}`;
    return [
        {
            id: `${prefix}_1`,
            zoneId,
            label: '西畦菜田',
            xPct: 28,
            yPct: 55,
            cropId: 'gray_potato',
            progressSlots: 2.2,
            moisture: 68,
            fertilized: false,
            tarpCovered: false,
            health: 92,
            blighted: false,
        },
        {
            id: `${prefix}_2`,
            zoneId,
            label: '中畦菜田',
            xPct: 47,
            yPct: 56,
            cropId: null,
            progressSlots: 0,
            moisture: 60,
            fertilized: false,
            tarpCovered: false,
            health: 100,
            blighted: false,
        },
        {
            id: `${prefix}_3`,
            zoneId,
            label: '药草温畦',
            xPct: 67,
            yPct: 55,
            cropId: 'hemostatic_mugwort',
            progressSlots: 3.0,
            moisture: 72,
            fertilized: false,
            tarpCovered: true,
            health: 96,
            blighted: false,
        },
    ];
}

function makeDefaultPensForZone(zoneId) {
    const prefix = zoneId === 'farm_slope' ? 'pen' : `pen_${zoneId}`;
    return [
        {
            id: `${prefix}_1`,
            zoneId,
            label: '东坡禽畜棚',
            xPct: 47,
            yPct: 33,
            speciesId: 'coop_chicken',
            count: 2,
            fed: true,
            hygiene: 76,
            guarded: false,
            produceSlots: 2.0,
            readyHarvest: false,
            sick: false,
        },
        {
            id: `${prefix}_2`,
            zoneId,
            label: '南坡牲畜栏',
            xPct: 37,
            yPct: 74,
            speciesId: null,
            count: 0,
            fed: false,
            hygiene: 100,
            guarded: false,
            produceSlots: 0,
            readyHarvest: false,
            sick: false,
        },
    ];
}

export function createInitialHomesteadState() {
    const beds = {};
    const pens = {};
    for (const b of makeDefaultCropBedsForZone('farm_slope')) beds[b.id] = b;
    for (const p of makeDefaultPensForZone('farm_slope')) pens[p.id] = p;
    return {
        beds,
        pens,
        manureStock: 2, // 粪肥库存（由畜棚清理产出，反哺菜畦增产）
        ops: [],
    };
}

export function ensureHomesteadState(state) {
    if (!state || typeof state !== 'object') return createInitialHomesteadState();
    if (!state.homestead || !state.homestead.beds || !state.homestead.pens) {
        state.homestead = createInitialHomesteadState();
    }
    // 任何新拓疆出的 hasHomestead 分区（如河滩）自动配齐专属菜畦与畜栏
    for (const z of Object.values(state?.zones?.byId || {})) {
        if (!z || !z.unlocked || !z.hasHomestead || z.id === 'farm_slope') continue;
        const probeId = `bed_${z.id}_1`;
        if (!state.homestead.beds[probeId]) {
            for (const b of makeDefaultCropBedsForZone(z.id)) {
                b.cropId = null;
                b.progressSlots = 0;
                state.homestead.beds[b.id] = b;
            }
            for (const p of makeDefaultPensForZone(z.id)) {
                p.speciesId = null;
                p.count = 0;
                state.homestead.pens[p.id] = p;
            }
        }
    }
    return state.homestead;
}

export function listHomesteadForZone(state, zoneId) {
    const hs = ensureHomesteadState(state);
    const beds = Object.values(hs.beds).filter((b) => b && b.zoneId === zoneId);
    const pens = Object.values(hs.pens).filter((p) => p && p.zoneId === zoneId);
    return { beds, pens, manureStock: Number(hs.manureStock) || 0 };
}

// 随时间段推进（无论是现实 150s 时钟还是手动休整/过日）推进作物生长、水分蒸发、畜棚产蛋与卫生衰减
export function advanceHomesteadBySlots(state, slots = 1) {
    const hs = ensureHomesteadState(state);
    const delta = Math.max(0, Number(slots) || 0);
    if (delta <= 0) return { events: [] };
    const events = [];

    for (const bed of Object.values(hs.beds)) {
        if (!bed || !bed.cropId) continue;
        if (bed.zoneId && state?.zones?.byId?.[bed.zoneId] && !state.zones.byId[bed.zoneId].unlocked) continue;
        const def = getCropDef(bed.cropId);
        if (!def) continue;
        // 水分自然流失（按 2~4 天作物周期校准：约 26%~34%/日，两天一浇水即可稳健生长，久旱 4 天以上枯死）
        bed.moisture = Math.max(0, Math.round((bed.moisture ?? 70) - delta * (4.5 + def.waterNeed * 2)));
        if (bed.moisture <= 10) {
            bed.health = Math.max(0, Math.round((bed.health ?? 100) - delta * 8));
            if (bed.health <= 0) {
                bed.cropId = null;
                bed.progressSlots = 0;
                bed.blighted = true;
                events.push(`${bed.label}的${def.name}因久旱枯死。`);
                continue;
            }
        }
        const moistureFactor = bed.moisture >= 35 ? 1 : (bed.moisture >= 15 ? 0.6 : 0.2);
        const fertFactor = bed.fertilized ? 1.25 : 1;
        bed.progressSlots = Math.min(def.growSlots, Math.round(((bed.progressSlots || 0) + delta * moistureFactor * fertFactor) * 100) / 100);
    }

    for (const pen of Object.values(hs.pens)) {
        if (!pen || !pen.speciesId || (Number(pen.count) || 0) <= 0) continue;
        if (pen.zoneId && state?.zones?.byId?.[pen.zoneId] && !state.zones.byId[pen.zoneId].unlocked) continue;
        const def = getLivestockDef(pen.speciesId);
        if (!def) continue;
        pen.hygiene = Math.max(0, Math.round((pen.hygiene ?? 80) - delta * (3.5 + pen.count * 1.2)));
        if (pen.hygiene <= 15 && !pen.sick) {
            pen.sick = true;
            events.push(`${pen.label}粪污堆积过久，${def.name}出现畜疫征兆，急需清粪！`);
        }
        if (pen.fed && !pen.sick) {
            pen.produceSlots = Math.min(def.cycleSlots, Math.round(((pen.produceSlots || 0) + delta) * 100) / 100);
            if (pen.produceSlots >= def.cycleSlots) {
                pen.readyHarvest = true;
            }
            pen.fedSlotsElapsed = Math.round(((Number(pen.fedSlotsElapsed) || 0) + delta) * 100) / 100;
            if (pen.fedSlotsElapsed >= 3) {
                pen.fed = false; // 累计满 3 时段（18 小时）需重新投喂，杜绝单步推进永饱漏洞
                pen.fedSlotsElapsed = 0;
            }
        }
    }

    return { events };
}

// 末世天灾 / 夜袭对农牧区造成真实破坏（挂接威胁结算与恶劣天气）
export function applyHomesteadDisasterImpact(state, { disasterKind = 'acid_rain', severity = 1, preps = [] } = {}) {
    const hs = ensureHomesteadState(state);
    const prepSet = new Set(Array.isArray(preps) ? preps : []);
    const notes = [];
    const sev = Math.max(0.4, Math.min(2, Number(severity) || 1));

    if (disasterKind === 'acid_rain' || disasterKind === 'cold_snap' || disasterKind === 'deep_freeze') {
        const hasCampTarp = prepSet.has('acid_tarps') || prepSet.has('thermal_curtains') || prepSet.has('kiln_overdrive');
        for (const bed of Object.values(hs.beds)) {
            if (!bed || !bed.cropId) continue;
            if (bed.zoneId && state?.zones?.byId?.[bed.zoneId] && !state.zones.byId[bed.zoneId].unlocked) continue;
            const def = getCropDef(bed.cropId);
            if (!def) continue;
            const protectedBed = Boolean(bed.tarpCovered || hasCampTarp);
            const res = disasterKind === 'acid_rain' ? def.acidResilience : def.coldResilience;
            const dmg = protectedBed ? Math.round(10 * sev) : Math.round((48 - res * 22) * sev);
            bed.health = Math.max(0, (bed.health ?? 100) - dmg);
            if (bed.health <= 0) {
                notes.push(`${bed.label}未护妥，${def.name}在${disasterKind === 'acid_rain' ? '酸雨' : '寒潮'}中整畦毁损！`);
                bed.cropId = null;
                bed.progressSlots = 0;
                bed.tarpCovered = false;
                bed.blighted = true;
            } else if (!protectedBed && dmg >= 25) {
                notes.push(`${bed.label}的${def.name}受损（健康降至 ${bed.health}%）。`);
            }
        }
    }

    if (disasterKind === 'mutant_beast' || disasterKind === 'mutant_beasts' || disasterKind === 'raider_band' || disasterKind === 'raider_ambush' || disasterKind === 'zombie_horde') {
        const hasCampPerimeter = prepSet.has('flame_barrels')
            || prepSet.has('spotlight_torches')
            || prepSet.has('beast_traps_bait')
            || prepSet.has('cellar_stash')
            || prepSet.has('fuel_barrels')
            || prepSet.has('perimeter_flares')
            || prepSet.has('barricade_spikes');
        for (const pen of Object.values(hs.pens)) {
            if (!pen || !pen.speciesId || (Number(pen.count) || 0) <= 0) continue;
            if (pen.zoneId && state?.zones?.byId?.[pen.zoneId] && !state.zones.byId[pen.zoneId].unlocked) continue;
            const def = getLivestockDef(pen.speciesId);
            if (pen.guarded || hasCampPerimeter) {
                pen.guarded = false; // 护栏经受一次冲击耗损
                notes.push(`${pen.label}的加固护栏顶住了夜袭，畜群无恙。`);
            } else {
                pen.count = Math.max(0, pen.count - 1);
                if (pen.count === 0) pen.speciesId = null;
                notes.push(`${pen.label}疏于设防，遭到袭击损失 1 头${def?.name || '家畜'}！`);
            }
        }
    }

    return { notes };
}

// 统一执行农牧交互 op（播种 / 浇水 / 施粪肥 / 盖防酸棚布 / 收获 / 养畜 / 投喂 / 清粪 / 设防 / 收畜产）
export function applyHomesteadActionOp(state, config, op = {}) {
    const hs = ensureHomesteadState(state);
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'no-camp' };

    const action = String(op.action || '').trim();
    const targetId = String(op.targetId || '').trim();

    if (['plant', 'water', 'fertilize', 'tarp', 'harvest-crop'].includes(action)) {
        const bed = hs.beds[targetId];
        if (!bed) return { ok: false, reason: 'bed-not-found', message: '未找到对应菜畦。' };

        if (action === 'plant') {
            const def = getCropDef(op.itemId);
            if (!def) return { ok: false, reason: 'unknown-crop', message: '未知作物品种。' };
            if (bed.cropId) return { ok: false, reason: 'bed-occupied', message: '该菜畦已有在种作物。' };
            const afford = hasEnoughResources(camp.resources, def.seedCost);
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '播种所需净水/种源不足。' };
            deductResources(camp, def.seedCost);
            bed.cropId = def.id;
            bed.progressSlots = 0;
            bed.moisture = Math.min(100, (bed.moisture || 50) + 30);
            bed.health = 100;
            bed.fertilized = false;
            bed.blighted = false;
            hs.ops.push({ ...op });
            return { ok: true, message: `${bed.label}已播下${def.name}。` };
        }
        if (action === 'water') {
            const afford = hasEnoughResources(camp.resources, { water: 1 });
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '净水不足。' };
            deductResources(camp, { water: 1 });
            bed.moisture = 100;
            bed.health = Math.min(100, (bed.health || 80) + 12);
            hs.ops.push({ ...op });
            return { ok: true, message: `${bed.label}已浇透。` };
        }
        if (action === 'fertilize') {
            if ((Number(hs.manureStock) || 0) < 1) {
                return { ok: false, reason: 'no-manure', message: '粪肥不足，可先清理畜棚收集。' };
            }
            if (!bed.cropId) return { ok: false, reason: 'bed-empty', message: '请先播种再施肥。' };
            hs.manureStock -= 1;
            bed.fertilized = true;
            bed.health = Math.min(100, (bed.health || 80) + 8);
            hs.ops.push({ ...op });
            return { ok: true, message: `${bed.label}已施粪肥，增产提速。` };
        }
        if (action === 'tarp') {
            if (bed.tarpCovered) return { ok: true, alreadyDone: true, message: '已架好防酸棚布。' };
            const afford = hasEnoughResources(camp.resources, { wood: 2, scrap: 1 });
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '搭棚所需木材/废铁不足。' };
            deductResources(camp, { wood: 2, scrap: 1 });
            bed.tarpCovered = true;
            hs.ops.push({ ...op });
            return { ok: true, message: `${bed.label}已架设防酸防霜棚布。` };
        }
        if (action === 'harvest-crop') {
            const def = getCropDef(bed.cropId);
            if (!def) return { ok: false, reason: 'bed-empty' };
            if ((Number(bed.progressSlots) || 0) + 1e-6 < def.growSlots) {
                return { ok: false, reason: 'not-ripe', message: '作物尚未成熟。' };
            }
            const healthMult = Math.max(0.4, (Number(bed.health) || 100) / 100);
            const qty = Math.max(1, Math.round((def.baseYield + (bed.fertilized ? def.fertilizedBonus : 0)) * healthMult));
            const targetRes = (def.yieldResource === 'medicine' || def.yieldResource === 'meds')
                ? (Object.prototype.hasOwnProperty.call(camp.resources || {}, 'medicine') ? 'medicine' : 'meds')
                : def.yieldResource;
            applyResourceChange(camp, config, targetRes, qty);
            if (def.moraleOnHarvest) {
                camp.morale = Math.min(100, readMorale(camp.morale) + def.moraleOnHarvest);
            }
            bed.cropId = null;
            bed.progressSlots = 0;
            bed.fertilized = false;
            bed.health = 100;
            hs.ops.push({ ...op, qty });
            const unitName = (targetRes === 'medicine' || targetRes === 'meds') ? '盒药品' : '份口粮';
            return { ok: true, qty, message: `收获${def.name}：+${qty} ${unitName}。` };
        }
    }

    if (['stock-pen', 'feed-pen', 'clean-pen', 'guard-pen', 'harvest-pen'].includes(action)) {
        const pen = hs.pens[targetId];
        if (!pen) return { ok: false, reason: 'pen-not-found', message: '未找到对应畜棚。' };

        if (action === 'stock-pen') {
            const def = getLivestockDef(op.itemId);
            if (!def) return { ok: false, reason: 'unknown-livestock' };
            if (pen.speciesId && pen.speciesId !== def.id && pen.count > 0) {
                return { ok: false, reason: 'pen-different-species', message: '同一畜棚只能圈养同种家畜。' };
            }
            if ((Number(pen.count) || 0) >= def.maxCount) {
                return { ok: false, reason: 'pen-full', message: '该畜棚已满栏。' };
            }
            const afford = hasEnoughResources(camp.resources, def.buyCost);
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '引种建栏物资不足。' };
            deductResources(camp, def.buyCost);
            pen.speciesId = def.id;
            pen.count = (Number(pen.count) || 0) + 1;
            pen.fed = true;
            pen.sick = false;
            hs.ops.push({ ...op });
            return { ok: true, message: `${pen.label}新入栏 1 只${def.name}（共 ${pen.count} 只）。` };
        }
        if (action === 'feed-pen') {
            const def = getLivestockDef(pen.speciesId);
            if (!def || pen.count <= 0) return { ok: false, reason: 'pen-empty' };
            const cost = { food: def.dailyFeed };
            const afford = hasEnoughResources(camp.resources, cost);
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '饲料口粮不足。' };
            deductResources(camp, cost);
            pen.fed = true;
            hs.ops.push({ ...op });
            return { ok: true, message: `已给${pen.label}投喂饲料。` };
        }
        if (action === 'clean-pen') {
            if (!pen.speciesId || pen.count <= 0) return { ok: false, reason: 'pen-empty' };
            const curHyg = Number.isFinite(Number(pen.hygiene)) ? Number(pen.hygiene) : 100;
            if (curHyg >= 92 && !pen.sick) {
                return { ok: false, reason: 'pen-already-clean', message: `${pen.label}尚算洁净（${Math.round(curHyg)}%），暂无需清粪。` };
            }
            const def = getLivestockDef(pen.speciesId);
            const gainedManure = curHyg < 70 ? Math.max(1, def?.manurePerCycle || 1) : 1;
            pen.hygiene = 100;
            pen.sick = false;
            hs.manureStock = (Number(hs.manureStock) || 0) + gainedManure;
            hs.ops.push({ ...op, gainedManure });
            return { ok: true, gainedManure, message: `清理${pen.label}完毕，收集粪肥 +${gainedManure}。` };
        }
        if (action === 'guard-pen') {
            if (pen.guarded) return { ok: true, alreadyDone: true, message: '围栏已加固。' };
            const afford = hasEnoughResources(camp.resources, { wood: 3, scrap: 2 });
            if (!afford.ok) return { ok: false, reason: 'insufficient-resources', message: '加固护栏建材不足。' };
            deductResources(camp, { wood: 3, scrap: 2 });
            pen.guarded = true;
            hs.ops.push({ ...op });
            return { ok: true, message: `${pen.label}已加装防狼刺栅。` };
        }
        if (action === 'harvest-pen') {
            const def = getLivestockDef(pen.speciesId);
            if (!def || pen.count <= 0 || !pen.readyHarvest) {
                return { ok: false, reason: 'pen-not-ready', message: '尚无待收畜产。' };
            }
            const qty = Math.max(1, def.yieldPerHead * pen.count);
            applyResourceChange(camp, config, def.yieldResource, qty);
            if (def.moraleBonus) {
                camp.morale = Math.min(100, readMorale(camp.morale) + def.moraleBonus);
            }
            hs.manureStock = (Number(hs.manureStock) || 0) + (def.manurePerCycle || 1);
            pen.produceSlots = 0;
            pen.readyHarvest = false;
            hs.ops.push({ ...op, qty });
            return { ok: true, qty, message: `${pen.label}收获 +${qty} 份口粮、粪肥 +${def.manurePerCycle || 1}。` };
        }
    }

    return { ok: false, reason: 'unknown-homestead-action' };
}
