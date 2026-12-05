// R27 回归：跨日结算按成员汇总伤势（byMember），士气标签显示「N 人 / M 次」，士气数值不变。
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { settleDay } from '../src/survival/day-settle.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

// 甲：在岗且体精将尽 → 当日断供 + 过劳各恶化一次；乙：休息，只因断供恶化一次
function buildStarvingCamp() {
    return {
        clock: { day: 3 },
        camp: {
            lots: {},
            resources: { food: 0, water: 0 },
            morale: 60,
            memberCount: 2,
            beds: 0,
            consecutiveStarvationDays: 1,
            assignments: { a: 'lot-x' },
        },
        survivors: {
            byId: {
                a: { id: 'a', name: '甲', status: 'member', injury: 10, stamina: 4, energy: 4, wounds: [] },
                b: { id: 'b', name: '乙', status: 'member', injury: 0, stamina: 90, energy: 90, wounds: [] },
            },
        },
    };
}

test('R27: one member hit by both shortage and burnout yields a single byMember entry whose final equals member.injury', () => {
    const cfg = getConfig();
    const { state, report } = settleDay(buildStarvingCamp(), cfg, { sessionId: 'sess-r27', settledDay: 3, nextDay: 4 });
    const { worsened, byMember } = report.injury;

    assert.equal(worsened.length, 3, 'raw worsened keeps one entry per worsening');
    assert.equal(byMember.length, 2);
    const a = byMember.find((m) => m.survivorId === 'a');
    assert.deepEqual(a.parts.map((p) => p.reason).sort(), ['burnout', 'shortage']);
    assert.equal(a.final, state.survivors.byId.a.injury);
    assert.equal(a.final, 10 + a.parts.reduce((sum, p) => sum + p.added, 0));
    assert.equal(a.dead, false);
    const b = byMember.find((m) => m.survivorId === 'b');
    assert.deepEqual(b.parts, [{ reason: 'shortage', added: 12 }]);
    assert.equal(b.final, state.survivors.byId.b.injury);
});

test('R27: morale label counts distinct members and worsening events, penalty value is unchanged', () => {
    const cfg = getConfig();
    const { report } = settleDay(buildStarvingCamp(), cfg, { sessionId: 'sess-r27', settledDay: 3, nextDay: 4 });
    const row = report.morale.breakdown.find((r) => r.key === 'worsened');
    assert.equal(row.label, '伤势恶化（2 人 / 3 次）');
    // 惩罚仍按条数 ×4（3 条 → -12），总士气变化等于各分项之和
    assert.equal(row.delta, -12);
    assert.equal(report.morale.delta, report.morale.breakdown.reduce((sum, r) => sum + r.delta, 0));
    assert.equal(report.morale.after, 60 + report.morale.delta);
});
