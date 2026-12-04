// P71 / P91 回归测试：士气为 0 边界不得被当作缺失默认值 60
import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_MORALE, readMorale } from '../src/survival/morale.js';
import { computeChatterStateSignature } from '../src/survival/camp-chatter-director.js';
import { settleDay } from '../src/survival/day-settle.js';
import { applyExpeditionReturnOp } from '../src/survival/expedition-planner.js';
import { applyIncidentResolveOp } from '../src/survival/camp-engine.js';
import { resolveThreatArrivalOp } from '../src/survival/tactical-check-engine.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

test('P71: readMorale keeps 0 and only falls back to 60 when missing or non-finite', () => {
    assert.equal(DEFAULT_MORALE, 60);
    assert.equal(readMorale(0), 0);
    assert.equal(readMorale('0'), 0);
    assert.equal(readMorale(15), 15);
    assert.equal(readMorale(-5), 0);
    assert.equal(readMorale(120), 100);
    assert.equal(readMorale(undefined), 60);
    assert.equal(readMorale(null), 60);
    assert.equal(readMorale(''), 60);
    assert.equal(readMorale(NaN), 60);
    assert.equal(readMorale(Infinity), 60);
    assert.equal(readMorale(false), 60);
    assert.equal(readMorale(undefined, 45), 45);
});

test('P71: morale 0 starts from 0 across threat victory, incident resolve, expedition retreat, chatter tier, and day-settle events', () => {
    const config = getConfig();

    // 1. 营地闲聊档位：士气 0 必须判为 lo，而非 hi
    const sigZero = computeChatterStateSignature({ clock: { day: 11, slot: 0 }, camp: { morale: 0, resources: { food: 20, water: 20, wood: 20 } } });
    assert.ok(sigZero.includes('|mlo|'), `morale 0 chatter signature must be mlo, got: ${sigZero}`);
    const sigMissing = computeChatterStateSignature({ clock: { day: 11, slot: 0 }, camp: { resources: { food: 20, water: 20, wood: 20 } } });
    assert.ok(sigMissing.includes('|mhi|'), `missing morale chatter signature must default to 60 (mhi), got: ${sigMissing}`);

    // 2. 危机事件平息：士气 0 + 5 = 5（而非 65）
    const incState = { camp: { morale: 0, incidents: [{ id: 'inc_1', status: 'active' }] } };
    const incRes = applyIncidentResolveOp(incState, config, { incidentId: 'inc_1', resolution: 'suppressed' });
    assert.equal(incRes.ok, true);
    assert.equal(incState.camp.morale, 5);

    // 3. 探险撤回：士气 0 - 3 = 0（而非 57）
    const expState = {
        clock: { day: 11, slot: 2 },
        camp: { morale: 0, resources: { food: 5, water: 5 }, chronicles: [] },
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member', wounds: [] } } },
        expeditions: {
            byId: {
                exp_1: {
                    id: 'exp_1',
                    destId: config.destinations[0].id,
                    destName: config.destinations[0].name,
                    leader: 'lead',
                    squad: ['lead'],
                    status: 'active',
                    departDay: 11,
                    departSlot: 1,
                },
            },
        },
        chronicles: [],
    };
    const retRes = applyExpeditionReturnOp(expState, config, { expId: 'exp_1', outcome: 'retreated' });
    assert.equal(retRes.ok, true);
    assert.equal(expState.camp.morale, 0);

    // 4. 威胁胜利结算：士气 0 + moraleDelta 必须从 0 起算（不得跳到 60+）
    const threatState = {
        clock: { day: 11, slot: 2 },
        camp: { morale: 0, defense: 0, resources: { food: 5, water: 5, wood: 10, scrap: 10 }, lots: {} },
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member', injury: 0, wounds: [] } } },
        threat: {
            active: {
                id: 'thr_p71',
                typeId: 'horde',
                title: '游荡尸潮',
                status: 'arrived',
                intelLevel: 0,
                strength: 16,
                counterIds: [],
                prepsDone: [],
            },
            history: [],
        },
        chronicles: [],
    };
    const thRes = resolveThreatArrivalOp(threatState, config, { threatId: 'thr_p71', mode: 'combat-victory' }, { sessionId: 'p71-test' });
    assert.equal(thRes.ok, true);
    assert.ok(threatState.camp.morale < 20, `morale after victory from 0 must stay < 20 (got ${threatState.camp.morale})`);

    // 5. P91：跨日结算士气归 0 后，阶段 7 随机事件 +2 士气必须得 2（不得从 60 起算得 62）
    const dayConfig = {
        ...config,
        timeline: [{ id: 'tl_p91', day: 16, title: '补给节点', kind: 'event', brief: '测试', effects: { morale: 3 } }],
        rules: {
            ...config.rules,
            randomEventChance: 1,
            randomEvents: [{ id: 'ev_p91', title: '拾得漂流建材', kind: 'windfall', weight: 10, brief: '测试', effects: { morale: 2 } }],
        },
    };
    const settleInput = {
        clock: { day: 15, slot: 3 },
        startConfig: { difficulty: Object.keys(config.difficulty)[0] },
        camp: { morale: 0, resources: { food: 0, water: 0, wood: 5, scrap: 5 }, lots: {}, memberCount: 1 },
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 80, energy: 80, wounds: [] } } },
        timelineTriggered: [],
        chronicles: [],
    };
    const settled = settleDay(settleInput, dayConfig, { sessionId: 'p91-test', settledDay: 15, nextDay: 16 });
    assert.equal(settled.state.camp.morale, 5, 'morale 0 + timeline(+3) + random(+2) must equal 5, not 65');
});
