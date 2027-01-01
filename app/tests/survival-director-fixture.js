// 供引擎、重放与提示通道测试共用的导演响应：经正式的类型选择、清洗、落地入口。
import { buildEventSpawnOp, sanitizeDirectorEvent, selectDirectorType } from '../src/survival/camp-event-director.js';
import { applyEventSpawnOp } from '../src/survival/camp-events.js';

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
