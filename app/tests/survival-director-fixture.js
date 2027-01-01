// 供引擎、重放与提示通道测试共用的导演响应：经正式的类型选择、清洗、落地入口。
import { buildEventSpawnOp, sanitizeDirectorEvent, selectDirectorType } from '../src/survival/camp-event-director.js';
import { applyEventSpawnOp } from '../src/survival/camp-events.js';

export const emptyWorldInfo = async () => ({ ok: true, text: '' });
export const emptyRecentStory = async () => ({ ok: true, text: '' });
export const emptyDirectorContext = { resolveWorldInfo: emptyWorldInfo, readRecentStory: emptyRecentStory };

export function directorReply(overrides = {}) {
    return {
        kind: 'anomaly', badgeLabel: '旧桥', title: '过桥的商旅', summary: '商旅踩过摇晃的木桥，背包里传来清脆的金属响声。',
        choices: [
            { id: 'guide', label: '派人接应', cost: { food: 1 }, outcomeText: '接应的人赶到桥边，商旅从背包里取出零件道谢。', effects: { resources: { scrap: 2 } } },
            { id: 'wait', label: '远远招呼', outcomeText: '商旅停下脚步，朝我们笑着挥手致意。', effects: { morale: 1 } },
            { id: 'watch', label: '留意动静', outcomeText: '众人留在桥边守望，沿途的哨兵也松了口气。', effects: { raidWeaken: 1 } },
        ],
        ...overrides,
    };
}

export function questReply(overrides = {}) {
    return {
        title: '断桥下的电讯', shortLabel: '寻讯', summary: '半夜从桥底传来一串求救短音。',
        victimName: '', deadlineDays: 2, recruitsSurvivor: true,
        steps: [
            { kind: 'zone_clue', zoneId: 'kiln_yard', markerLabel: '短波记录', hint: '核对昨夜值守本。',
                discoveryText: '记录末尾有半串经纬度。', xPct: 54, yPct: 60, npcId: null, npcName: '' },
            { kind: 'expedition_rescue', zoneId: 'wasteland_gate', markerLabel: '桥梁图', hint: '在路口对照地图。',
                discoveryText: '坐标落在断桥下。', xPct: 47, yPct: 52, npcId: null, npcName: '' },
        ],
        expeditionDest: {
            name: '[搜救] 断桥涵洞', description: '半截桥墩下有人打着灯。', danger: 'high', travelSlots: 2,
            lootTable: [{ resource: 'food', min: 2, max: 4, weight: 40 }], enemyPool: ['流窜土枪手'],
        },
        rewardResources: { morale: 6, food: 2 }, penaltyResources: { morale: -4 },
        threatClueOnResolve: '涵洞里藏着敌军的补给箱。',
        ...overrides,
    };
}

export function questStartFixture(overrides) {
    return { v: 1, op: 'quest-start', ...questReply(overrides) };
}

export function spawnFixture(state, overrides) {
    const event = sanitizeDirectorEvent(directorReply(overrides), state, { generatedDay: state.clock.day });
    return applyEventSpawnOp(state, buildEventSpawnOp(event)).event;
}

export function recruitFixture(state) {
    const type = selectDirectorType(state);
    if (type.profile !== 'recruit') return null;
    const visitor = { name: '陈舟', gender: 'masc', description: '穿旧棉袄的修理工' };
    const event = sanitizeDirectorEvent(directorReply({ title: '门外来了修理工', summary: '一个修理工在门口请求收留。', choices: [
        { id: 'welcome_recruit', label: '分粮游说', cost: { food: 1 }, outcomeText: '修理工接过干粮，听你解释营地的规矩。', effects: { morale: 4, persuasionRecruit: { visitor } } },
        { id: 'welcome_shelter', label: '邀请入营', outcomeText: '修理工搓着双手，认真听你介绍营地的近况。', effects: { morale: 2, persuasionRecruit: { visitor } } },
        { id: 'refuse', label: '婉拒', outcomeText: '他收起行囊，沿着公路向远处走去。', effects: { morale: -2 } },
    ] }), state, { ...type, generatedDay: state.clock.day });
    return applyEventSpawnOp(state, { ...buildEventSpawnOp(event), eventId: 'recruit_at_gate' }).event;
}
