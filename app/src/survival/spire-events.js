import { createSeededRng } from './seeded-rng.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';

// 每个事件的前两条路分别是有代价的深入探索、确定收益；第三条始终可空手离开。
export const SPIRE_EVENTS = [
    ['旧世医疗冷柜', '断电的疫苗库里，最后一盏温控灯还在闪。',
        ['接回备用电源 · 智力', { stat: 'int', stamina: 7, resources: { medicine: 4 } }, '冷链尚未中断，四支针剂完好。', '熔丝烧断，冷柜里只剩碎玻璃。'],
        ['取走登记簿', { points: 24 }, '药品流向指向了另一处仓库。']],
    ['求救短波', '电台每隔半分钟就会报一次坐标，背景里有人咳嗽。',
        ['沿信号搜救 · 感知', { stat: 'wis', stamina: 10, rescue: true, reward: 'card' }, '你救下了电报员，他画出了伏击阵形。', '信号来自一台循环播放的录音机。'],
        ['记录频段', { points: 19 }, '你记下了沿线幸存者使用的暗号。']],
    ['被埋的拾荒者', '一只布满灰尘的手攥着背带，包还压在水泥板下。',
        ['抬起石板 · 力量', { stat: 'str', stamina: 8, rescue: true, reward: 'accessory' }, '拾荒者脱险，送出一件完好的随身装备。', '碎石滚落，你只得松手。'],
        ['带走铭牌', { points: 15 }, '铭牌上的地址依然清晰。']],
    ['铁锈帮弃箱', '一根细钢丝从箱盖下伸出，另一头没入杂草。',
        ['拆除绊线 · 敏捷', { stat: 'dex', hp: 5, reward: 'weapon' }, '钢丝落地，枪油味从箱里飘出来。', '弹簧夹住了手指，锁却纹丝不动。'],
        ['捡拾散弹', { resources: { ammo: 3 }, points: 8 }, '几发干燥的子弹滚进手心。']],
    ['酸雨防空洞', '酸水正沿着台阶流进地下工事，墙上挂着黄色的撤离图。',
        ['穿过积水 · 生命 −9%', { hp: 9, reward: 'armor' }, '靴底冒起白烟，你从门后拽出了防护装备。'],
        ['抄下通道图', { points: 20 }, '一条维修通道通向地表。']],
    ['卡死的售货机', '玻璃后躺着几只易拉罐，投币口已被敲掉。',
        ['撬开后板 · 体力 −12', { stamina: 12, resources: { food: 4, water: 2 } }, '罐头接连掉下，最下面还有两瓶水。'],
        ['拆走投币器', { resources: { scrap: 1 }, points: 12 }, '零件还能换点东西。']],
    ['流浪修械师', '老人用拐杖抵住千斤顶，车轴还差一点才够高。',
        ['帮忙换轴 · 体力 −14', { stamina: 14, reward: 'weapon' }, '老人擦干手，挑了件趁手的武器答谢。'],
        ['打听路况', { points: 23 }, '老人指出了两处新设的关卡。']],
    ['消防梯尽头', '铁梯随风摇晃，顶层的值班箱上印着救援队徽。',
        ['攀上楼顶 · 体质', { stat: 'con', stamina: 9, reward: 'card' }, '防水袋里的救援手册保留了整套战术图解。', '锚栓松脱，你沿着墙退回地面。'],
        ['收拢安全绳', { points: 18 }, '绳索只有末端几寸磨损。']],
    ['哑火的哨所', '射击孔后空无一人，一本值勤册钉在门上。',
        ['搜查弹药库 · 体力 −10', { stamina: 10, resources: { ammo: 8 }, points: 20 }, '最后一个弹匣还没拆封。'],
        ['翻看值勤册', { points: 25 }, '交班时间和巡查路线一目了然。']],
    ['盐碱地水井', '井口的水桶已经锈穿，井底还有一片微光。',
        ['下井打捞 · 生命 −6%', { hp: 6, reward: 'accessory' }, '井壁划破了手臂，好在那东西还能用。'],
        ['收集冷凝水', { resources: { water: 1 }, points: 9 }, '一瓶水刚好装满。']],
    ['断桥渡口', '守桥人拦住了去路。他身后的木筏上堆着发霉的军需箱。',
        ['替他守夜 · 魅力', { stat: 'cha', stamina: 10, reward: 'armor' }, '守桥人点了点头，掀开了军需箱。', '他摇摇头，撑着筏子离开了。'],
        ['交换水位情报', { points: 22 }, '你们在地图上标出了浅滩。']],
    ['密封档案车', '装甲车侧翻在沟里，通风口透出纸张焦糊的气味。',
        ['钻进车厢 · 生命 −8%', { hp: 8, reward: 'card' }, '你从火里抢出了最后一册野战条例。'],
        ['捡拾残页', { points: 26 }, '残页上还能辨出几个补给站的名字。']],
];

export function drawSpireEvents(seed) {
    const rng = createSeededRng(`events|${seed}`);
    const ids = SPIRE_EVENTS.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
}

// 副模型只能编排普通房间的叙事、检定属性和有限代价；访客、奖励及成功与否均由本地裁定。
const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max && !/[<>\[\]{}|\x00-\x1f]/.test(value);
const stats = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const bounds = { title: 16, scene: 90, action: 16, success: 60, failure: 60, safe: 16, clue: 60 };
// 旧草稿只有救援。模型可选题材，不能指定访客、物资数量或检定结果。
const storyEffects = {
    rescue: () => ({ rescue: true }),
    salvage: () => ({ resources: { scrap: 2 } }),
    repair: () => ({ resources: { water: 2 } }),
    survey: () => ({ reward: 'card' }),
};
const storyKind = item => item.kind === undefined ? 'rescue' : item.kind;
function validStory(item) {
    return item && typeof storyKind(item) === 'string' && Object.hasOwn(storyEffects, storyKind(item))
        && Object.entries(bounds).every(([key, max]) => text(item[key], max)) && stats.includes(item.stat);
}
export function validSpireStories(items) {
    return Array.isArray(items) && items.length > 0 && items.length <= 4 && items.every(item => validStory(item)
        && Object.keys(item).every(key => Object.hasOwn(bounds, key) || ['kind', 'stat', 'stamina', 'points'].includes(key))
        && Number.isInteger(item.stamina) && item.stamina >= 6 && item.stamina <= 14
        && Number.isInteger(item.points) && item.points >= 10 && item.points <= 25);
}

export async function planSpireStories(llm, dest, shouldStart = () => true, timeoutMs = 6000, state) {
    if (!llm?.request || !shouldStart()) return null;
    const controller = new AbortController();
    let timer;
    try {
        const prompt = {
            recall: { state, entities: [dest.name, dest.biome],
                query: [dest.name, dest.biome, `第${dest.ring}环`, ...(dest.traitIds || [])].filter(Boolean).join(' ') },
            system: '结合目的地的地貌和遗迹编排2至4个废土奇遇。只输出JSON数组。每项必填kind，首项rescue（营救一名无名幸存者），其余从salvage（拆解废件）、repair（修复取水设施）、survey（勘察战术线索）选取，不重复。其余字段：title标题16字内，scene现场90字内，action冒险动作16字内，stat检定属性str/dex/con/int/wis/cha，stamina体力代价6至14，success行动成功、failure行动受挫，safe安全收集情报动作16字内，clue情报内容，points情报积分10至25。结果各60字内。不写人名、入队、奖励或标签。',
            user: JSON.stringify({ 地点: dest.name, 地貌: dest.biome, 环层: dest.ring, 特征: dest.traitIds }),
        };
        const raw = await Promise.race([
            llm.request(prompt, { signal: controller.signal, shouldStart, leaseKey: 'spire-events', max_tokens: 1200 }),
            new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); }),
        ]);
        if (typeof raw !== 'string' || raw.length > 8000 || !shouldStart()) return null;
        const items = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        if (!Array.isArray(items)) return null;
        const stories = [];
        for (const item of items.slice(0, 4)) {
            if (!validStory(item) || !Number.isFinite(item.stamina) || !Number.isFinite(item.points)) continue;
            const { kind, title, scene, action, success, failure, safe, clue, stat, stamina, points } = item;
            if (stories.some(s => storyKind(s) === storyKind(item) || s.title === title.trim())) continue;
            const story = {
                ...(kind ? { kind } : {}), title: title.trim(), scene, action, success, failure, safe, clue, stat,
                stamina: Math.min(14, Math.max(6, Math.round(stamina))), points: Math.min(25, Math.max(10, Math.round(points))),
            };
            if (storyKind(item) === 'rescue') stories.unshift(story);
            else stories.push(story);
        }
        return validSpireStories(stories) ? stories : null;
    } catch { return null; }
    finally { clearTimeout(timer); controller.abort(); }
}

export function spireRoomEvent(room) {
    const s = room.story;
    return s ? [s.title, s.scene,
        [s.action, { stat: s.stat, stamina: s.stamina, ...storyEffects[storyKind(s)]() }, s.success, s.failure],
        [s.safe, { points: s.points }, s.clue]] : SPIRE_EVENTS[room.eventId];
}

export function resolveSpireEvent(state, party, eventId, index, seed, story) {
    const choice = spireRoomEvent({ eventId, story })?.slice(2)[index];
    if (!choice) return null;
    const [, effect, success, failure] = choice;
    const { stat, stamina, hp } = effect;
    if (!stat) return { ...effect, text: success };
    const check = runCampSkillCheck({ seed, stat, party, score: resolveProtagonistStatScore(state, stat), dc: 11 });
    return { ...(check.passed ? effect : { stamina, hp }), text: `${check.outcomeBadge} · ${check.passed ? success : failure}` };
}
