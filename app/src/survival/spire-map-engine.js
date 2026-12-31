// 探险地图与队伍快照只读取零层数据；地图、撤离、诱饵分别使用稳定的种子流。
import { createSeededRng, hashSeed32 } from './seeded-rng.js';
import { createMerchantStock, spireBagItem } from './survival-combat-rewards.js';
import { drawSpireEvents } from './spire-events.js';
import { resolveSurvivorSpecialties } from './specialty-bonuses.js';

const PLACES = {
    clinic_ruin: ['诊所配药室', '地下冷库'],
    industrial: ['总控值班室', '反应炉密室'],
    forest: ['护林木屋', '深林哨塔'],
    highway: ['高架收费站', '隧道指挥所'],
    cold_bunker: ['隔离气闸', '冻土档案库'],
    urban_ruin: ['街区警务站', '地铁避难所'],
};
const ROOMS = {
    combat: ['遭遇', '缴获补给', '碎石后面传来杂乱的脚步声。', ['断桥', '旧哨卡', '碎石坡', '岔路口']],
    elite: ['强敌', '重装物资', '钢板后露出一截发亮的枪管。', ['铁丝网阵地', '混凝土掩体', '路障工事']],
    scavenge: ['搜刮', '散落物资', '破帆布下露出几只封好的木箱。', ['旧货棚', '废车场', '装卸台', '补给站']],
    rest: ['休整', '恢复体力', '背风的角落还留着熄灭的炭火。', ['避风棚', '废弃岗亭', '临时营地']],
    scout: ['侦察', '撤离路线', '从这里能看清来路上的车辙。', ['水塔平台', '瞭望台']],
    merchant: ['游商', '交易', '篷布下挂着手写价目单。', ['流动货摊', '驮车商队']],
    event: ['事件', '未知', '废墟里有些不寻常的动静。', ['破败街口', '旧营地']],
    story: ['', '未知', '门缝里透出一线昏黄的灯光。'],
    'story-finale': ['', '未知', '锁链落在地上，门内一片寂静。'],
};

// 每种普通房间仍只抽取一次标题；每池至少两个候选，避免 rng.int 跳过抽取而改变后续路线。
const BIOME_ROOM_TITLES = {
    urban_ruin: {
        combat: ['坍塌立交', '断电街巷', '地铁检修道', '下沉广场'],
        elite: ['封锁站厅', '街垒缺口', '警戒天桥'],
        scavenge: ['地下商街', '快递分拣站', '旧报亭', '百货仓库'],
        rest: ['公寓门房', '旧影院', '候车长廊'],
        scout: ['钟楼平台', '写字楼顶'],
    },
    clinic_ruin: {
        combat: ['发热门诊', '急诊大厅', '药剂走廊', '住院连廊'],
        elite: ['隔离病区', '手术室前厅', '配电地下室'],
        scavenge: ['药品库房', '清创室', '消毒供应室', '器械库'],
        rest: ['护士站', '值班卧室', '候诊室'],
        scout: ['救护车坡道', '病房天台'],
    },
    industrial: {
        combat: ['焦炭栈桥', '铸造车间', '废轨岔口', '煤灰料场'],
        elite: ['冷却塔基座', '高炉平台', '汽轮机房'],
        scavenge: ['备件仓库', '管廊阀门间', '检修工棚', '机床库'],
        rest: ['工人食堂', '锅炉值班室', '更衣间'],
        scout: ['龙门吊顶', '烟囱环梯'],
    },
    highway: {
        combat: ['断裂桥面', '匝道弯口', '逆行车道', '隧道入口'],
        elite: ['防撞路障', '封锁车队', '立交桥墩'],
        scavenge: ['收费岗亭', '翻覆货车', '维修车库', '加油岛'],
        rest: ['紧急避车带', '服务区后院', '桥下涵洞'],
        scout: ['跨线天桥', '指路牌架'],
    },
    forest: {
        combat: ['枯松林道', '浅溪渡口', '荆棘山坳', '落木谷'],
        elite: ['伐木营寨', '断索吊桥', '山脊关隘'],
        scavenge: ['迷雾猎棚', '木材堆场', '林场车库', '捕兽陷坑'],
        rest: ['树根岩洞', '溪畔营火', '背风林地'],
        scout: ['雷达观测点', '崖顶树台'],
    },
    cold_bunker: {
        combat: ['霜封通道', '结冰甬道', '气密长廊', '冻裂竖井'],
        elite: ['防爆闸门', '警戒隔舱', '冰封哨位'],
        scavenge: ['冷藏舱', '除冰工具间', '密封库房', '备用泵房'],
        rest: ['供暖机房', '保温休眠舱', '避寒隔间'],
        scout: ['通风井口', '潜望镜室'],
    },
};

function merchantStock(seed, archetype = 'warrior') {
    const stock = createMerchantStock(seed, archetype);
    const goods = [...stock.cards, ...stock.equipment, ...stock.supplies].map(slot => {
        const item = spireBagItem(slot);
        const price = slot.kind === 'card' ? { common: 20, uncommon: 36, rare: 54 }[slot.rarity]
            : slot.kind === 'gear' ? 42 : 12;
        return { slot, price, weight: item ? spireWeight([item]) : 0 };
    });
    return { goods, purgePrice: stock.purgePrice, purgeUsed: false };
}

function floorKinds(floor, rng) {
    if (floor === 1) return ['combat', 'scavenge'];
    if (floor === 5) return ['story'];
    if (floor === 10) return ['story-finale'];
    const safe = floor === 4 || floor === 9;
    const choices = safe ? ['scavenge', 'rest', 'scout'] : ['combat', 'elite', 'scavenge', 'rest'];
    const count = safe ? 2 : rng.int(2, 3);
    const kinds = [];
    if (!safe) {
        // 深层必有敌情；第 3、8 层的主路由精英把守。
        const elite = floor === 3 || floor === 8 || rng.next() < (floor > 5 ? 0.6 : 0.2);
        kinds.push(...choices.splice(elite ? 1 : 0, 1));
    }
    while (kinds.length < count) kinds.push(...choices.splice(rng.int(0, choices.length - 1), 1));
    return rng.next() < 0.5 ? kinds.reverse() : kinds;
}

export function generateSpireMap({ seed, destId, destName, biome = 'urban_ruin', ring = 1, archetype = 'warrior' }) {
    const rng = createSeededRng(`spire|${seed}|${destId}|${biome}|${ring}`);
    const places = PLACES[biome] || PLACES.urban_ruin;
    // 独立种子分配特别房间，不扰动原路线、束腰和安全层。
    const special = createSeededRng(`rooms|${seed}|${destId}`);
    const merchants = [special.int(2, 3)];
    if (special.next() < 0.5) merchants.push(special.int(6, 8));
    const candidates = [2, 3, 6, 7, 8].filter(f => !merchants.includes(f));
    const events = new Map();
    const draw = drawSpireEvents(seed);
    for (let n = special.int(2, Math.min(4, candidates.length)); n; n--) {
        const [floor] = candidates.splice(special.int(0, candidates.length - 1), 1);
        events.set(floor, draw.pop());
    }
    const floors = [];
    for (let floor = 1; floor <= 10; floor++) {
        const kinds = floorKinds(floor, rng);
        const replacement = merchants.includes(floor) ? 'merchant' : events.has(floor) ? 'event' : null;
        if (replacement) {
            const side = kinds.findIndex(k => k !== 'elite' && k !== 'combat');
            kinds[side < 0 ? kinds.indexOf('combat') : side] = replacement;
        }
        const row = kinds.map((kind, i) => {
            const [kindLabel, lootHint, flavor, defaultTitles] = ROOMS[kind];
            const titles = BIOME_ROOM_TITLES[biome]?.[kind] || defaultTitles;
            const title = titles ? titles[rng.int(0, titles.length - 1)] : places[floor === 5 ? 0 : 1];
            const threat = kind === 'combat' || kind === 'elite'
                ? 8 + ring * 4 + floor * 2 + (kind === 'elite' ? 9 : 0) : 0;
            const id = `f${floor}_${i}`;
            return {
                ...(kind === 'merchant' ? { stock: merchantStock(`${seed}|${id}`, archetype) } : {}),
                ...(kind === 'event' ? { eventId: events.get(floor) } : {}),
                id, floor, col: (i + 1) / (kinds.length + 1), kind, title,
                kindLabel, flavor, nextIds: [], prevIds: [], threat, lootHint,
            };
        });
        // 横向相邻列相连，等宽时加一条单向斜线；单列束腰与整行相连。
        const prev = floors.at(-1) || [];
        const diagonal = rng.next() < 0.5 ? -1 : 1;
        prev.forEach((a, i) => row.forEach((b, j) => {
            const diff = row.length - prev.length;
            if (i !== j && j - i !== (diff || diagonal) && Math.min(prev.length, row.length) > 1) return;
            a.nextIds.push(b.id);
            b.prevIds.push(a.id);
        }));
        floors.push(row);
    }
    return { seed, destId, destName, biome, ring, floors };
}

export function shouldTriggerSpirePrefetch(exp) {
    if (exp.status !== 'active' || exp.pendingRoom || exp.pendingEncounter || exp.pendingAmbush) return null;
    const targetFloor = exp.currentFloor === 3 ? 5 : exp.currentFloor === 8 ? 10 : null;
    if (!targetFloor) return null;
    return { targetFloor, targetNodeId: `f${targetFloor}_0`, stage: targetFloor === 5 ? 'mid' : 'finale' };
}

function team(state, exp) {
    return exp.squad.map(id => state.survivors.byId[id]).filter(s => s && s.status !== 'left');
}

export function isSpireDowned(s) {
    return s.status === 'dead' || s.status === 'downed' || s.dead || s.downed || s.hp <= 0 && s.hp != null
        || s.injury >= 100 || s.wounds?.some(w => /倒地|阵亡/.test(w.label || w));
}

function severe(s) {
    return s.injury >= 70 || s.wounds?.some(w => ['heavy', 'severe'].includes(w.severity) || /重伤|重度|重创/.test(w.label || w));
}

export function computeSpireTeamFingerprint(state, exp) {
    const members = team(state, exp);
    return JSON.stringify({ ids: members.map(s => s.id).sort(), wiped: members.every(isSpireDowned) });
}

export function isSpirePrefetchStale(prefetchFp, currentFp) {
    return !prefetchFp || prefetchFp !== currentFp;
}

export function evaluateSpireGameOver(state, exp) {
    const wiped = !team(state, exp).some(s => !isSpireDowned(s));
    const lead = state.survivors.byId.lead;
    if (!wiped && !(lead && isSpireDowned(lead))) return { gameOver: false };
    const location = exp.destName || exp.destId;
    const day = state.clock?.day || 1;
    return {
        gameOver: true, reason: wiped ? 'squad-wiped' : 'lead-dead', day, location,
        summary: `第${day}天，${location}第${exp.currentFloor}层，${wiped ? '出征小队全灭' : '营长阵亡'}。`,
    };
}

export const SPIRE_ITEM_WEIGHTS = Object.freeze({
    weapon: 2.2, armor: 2.8, accessory: 0.6, keepsake: 0.5, misc: 0.5, item: 0.6, consumable: 0.6,
    food: 0.5, water: 1, wood: 2, scrap: 1.5, meds: 0.4, medicine: 0.4, ammo: 0.3, fuel: 1.5, blueprint: 0.1,
    ration: 0.5, bandage: 0.3, antibiotic: 0.2, stim: 0.2, purifier: 0.1, flashbang: 0.5, smoke_bomb: 0.5,
    grenade: 0.6, frag_grenade: 0.6, stim_shot: 0.2, firearm: 3.5, 枪械: 3.5, equip: 1.2, treasure: 1.2,
});
const kg = value => Math.round(value * 100) / 100;

export function computePartyCarryCapacity(survivors) {
    const perMember = survivors.filter(s => s.status !== 'left').map(s => {
        const str = Number(s.attrs?.str ?? s.str ?? s.abilities?.str ?? s.attributes?.str) || 10;
        const base = Math.max(8, Math.round(str * 2.5));
        const capacity = isSpireDowned(s) ? 0 : kg((s.maxWeight ?? base) * (severe(s) ? 0.65 : 1));
        return { id: s.id, name: s.name || s.id, str, capacity };
    });
    return { totalCapacity: kg(perMember.reduce((sum, s) => sum + s.capacity, 0)), perMember };
}

export const SPIRE_LOAD_LIMIT = '负重已达临界上限，请先丢弃行囊物品减负后再前进';

export function computeEncumbranceTier(weight, capacity) {
    if (weight >= capacity) return 'overloaded';
    const ratio = weight / capacity;
    return ratio < 0.7 ? 'light' : ratio < 0.85 ? 'heavy' : 'strained';
}

export function spireWeight(bag) {
    if (Array.isArray(bag)) return bag.reduce((sum, item) => {
        const unit = item.weight ?? SPIRE_ITEM_WEIGHTS[item.slot] ?? SPIRE_ITEM_WEIGHTS[item.kind] ?? SPIRE_ITEM_WEIGHTS[item.id] ?? 1.2;
        return sum + unit * (item.count ?? 1);
    }, 0);
    return Object.entries(bag || {}).reduce((sum, [key, count]) => sum + (SPIRE_ITEM_WEIGHTS[key] ?? 1.2) * count, 0);
}

export function computeExpeditionCarryState(state, exp) {
    const { totalCapacity: capacityKg } = computePartyCarryCapacity(team(state, exp));
    const broughtKg = kg(spireWeight(exp.broughtSupplies) + spireWeight(exp.tacticalBag));
    const lootKg = kg(spireWeight(exp.bagLoot) + spireWeight(exp.bagItems));
    const usedKg = kg(broughtKg + lootKg);
    const ratio = usedKg ? usedKg / capacityKg : 0;
    const status = computeEncumbranceTier(usedKg, capacityKg);
    return { usedKg, broughtKg, lootKg, capacityKg, ratio, overloaded: status === 'overloaded', status };
}

export function checkSpireLoad({ usedKg, capacityKg }, resources, items) {
    const deltaKg = kg(spireWeight(resources) + spireWeight(items));
    const excessKg = kg(usedKg + deltaKg - capacityKg);
    return excessKg > 0 ? { ok: false, reason: 'overweight', excessKg, message: `超出 ${excessKg} kg，先减负或放弃携带` }
        : { ok: true, deltaKg };
}

export function computeExtractionAmbushChance(state, exp) {
    const factors = [];
    const add = (label, percent) => { if (percent) factors.push({ label, percent }); };
    add('区域风险', [0, 15, 25, 35][exp.ring] || 15);
    add('深入腹地', (exp.currentFloor || 0) * 4);
    const { status } = computeExpeditionCarryState(state, exp);
    const valuable = exp.bagLoot?.blueprint || exp.bagItems?.some(item =>
        ['blueprint', 'treasure'].includes(item.slot || item.kind) || /图纸|宝物/.test(item.name));
    if (valuable) add('贵重战利品', 10);
    if (status === 'heavy') add('偏重', 10);
    if (status === 'strained') add('沉重', 22);
    if (status === 'overloaded') add('满载', 28);
    add('营地警戒', Math.min(15, Math.max(0, state.camp?.noise?.raidPressureBonus || 0)));
    const scout = team(state, exp).some(s => !isSpireDowned(s) && resolveSurvivorSpecialties(s).some(sp =>
        sp.tags.includes('recon') || /侦察|斥候|scout|recon/.test(`${sp.id} ${sp.name} ${sp.category}`)));
    if (scout) add('斥候掩护', -12);
    if (exp.scouted) add('已侦察退路', -6);
    const cover = ['flashbang', 'smoke_bomb'].find(key => exp.broughtSupplies?.[key] > 0 || exp.tacticalBag?.[key] > 0);
    if (cover) factors.push({ label: cover === 'flashbang' ? '闪光弹' : '烟雾弹', percent: -20, itemId: cover });
    const percent = Math.min(85, Math.max(5, Math.round(factors.reduce((sum, f) => sum + f.percent, 0))));
    return { chance: percent / 100, percent, factors };
}

export function resolveSpireExtractionRoll(seed, exp, chance, { useDecoyDrop = false } = {}) {
    const key = `extract|${seed}|${exp.expId}|${exp.currentNodeId}`;
    const rng = createSeededRng(key);
    const roll = rng.next();
    const ambushed = roll < chance;
    const bagLoot = { ...exp.bagLoot };
    const dropped = {};
    let pendingEncounter = null;
    if (ambushed && useDecoyDrop) {
        // 按总件数一次舍入，避免每种资源只带 1 件时完全免损。
        const rate = rng.int(35, 50) / 100;
        let total = 0;
        for (const id of Object.keys(bagLoot).sort()) {
            const amount = Math.round((total + bagLoot[id]) * rate) - Math.round(total * rate);
            total += bagLoot[id];
            if (amount) dropped[id] = amount;
            bagLoot[id] -= amount;
            if (!bagLoot[id]) delete bagLoot[id];
        }
    } else if (ambushed) {
        pendingEncounter = {
            expId: exp.expId, destId: exp.destId, destName: exp.destName, nodeIndex: exp.currentFloor - 1,
            combatId: `spire_ambush_${hashSeed32(key).toString(36)}`, enemyName: '拦路者',
            enemyTier: exp.ring >= 3 ? 'elite' : 'normal', danger: exp.ring >= 3 ? 3 : 2,
            allies: [], resolved: false, extraction: true,
        };
    }
    return { roll, ambushed, bagLoot, dropped, pendingEncounter };
}
