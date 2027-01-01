import { directorReply, emptyWorldInfo } from './survival-director-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import { SecondaryLlmError } from '../src/host/secondary-llm-result.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
import { createCampChatterDirector } from '../src/survival/camp-chatter-director.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { createCampIntrigue } from '../src/survival/camp-intrigue-engine.js';
import { requestBlueprintDraft } from '../src/survival/blueprint-director.js';
import { createRegionDirector } from '../src/survival/region-director.js';
import { createInitialRegionsState } from '../src/survival/expedition-planner.js';
import { requestSurvivalEnemies } from '../src/visual/survival/survival-combat-host.js';
import { planSpireStories } from '../src/survival/spire-events.js';
import { hydrateOfferWithLlmCards, planSpireLlmCardNames } from '../src/survival/survival-combat-rewards.js';
import { createLedgerCompressionRunner } from '../src/survival/camp-ledger-compression-runner.js';
import { inspectDatabasePlugin, REQUIRED_DB_PLUGIN_VERSION } from '../src/survival/db-plugin-guard.js';

function stateFor(n) {
    return {
        clock: { day: 3 + n, slotName: '黄昏' }, era: n,
        camp: { established: true, name: `营地${n}`, lots: {}, resources: {}, morale: 60,
            intrigue: { ...createCampIntrigue(), hiddenRoles: n === 1 ? { b: 'spy' } : {} } },
        survivors: { byId: {
            a: { id: 'a', name: `林原${n}`, status: 'member', recruitedDay: 2 },
            b: { id: 'b', name: '卓飞', status: 'member' },
        } },
        regions: createInitialRegionsState(),
        chronicles: [{ day: 3, id: 'c', writeSeq: 1, kind: 'event', source: 'survival', tags: ['设施竣工'],
            title: `水井${n}`, overview: `完工${n}`, participants: ['a'], details: '检查泵机', impact: '净水增加' }],
        ledgerFloors: [{ through: 1, turnId: 't' }], headTurnId: 't',
    };
}

const empty = { ok: true, value: { text: '', rows: [] } };
function capture(n = 1) {
    const calls = [], queries = [], gates = [];
    const api = {
        zeroLayer: { getSnapshot(input) { gates.push(input); return { ok: true, value: { status: 'published' } }; } },
        recallZeroLayerChronicles(input) {
            queries.push(input);
            return { ok: true, value: { text: `昨日记录${n}`, rows: [{ indexCode: 'AM0001', participants: input.participants || [] }] } };
        },
        callAI(messages, options) { calls.push({ messages, options }); return '{}'; },
    };
    const host = { AutoCardUpdaterAPI: api };
    const llm = createShujukuSecondaryLlm(host);
    return { llm, api, calls, queries, gates, host };
}

async function summarize(state, secondaryLlm, api) {
    const snap = { ok: true, sessionId: 's', branchId: 'main', headTurnId: 't', revision: 1, status: 'published' };
    const context = { chatMetadata: {}, getTokenCountAsync: () => 10001, saveMetadata: () => true };
    const warnings = [], writes = [];
    api.appendZeroLayerChronicle = input => { writes.push(input); return { ok: false, error: { code: 'pending-turn' } }; };
    const runner = createLedgerCompressionRunner({ secondaryLlm, getContext: () => context, getApi: () => api,
        warn: reason => warnings.push(reason), onView() {}, replay: () => state,
        logicalSource: { getCached: () => snap, read: () => snap, getCachedTable: () => ({
            table: { name: '纪要表', content: [['编码索引', '概览', '纪要'], ['AM0001', '前情', '巡夜']] },
        }) },
    });
    await runner.notify(snap);
    return { warnings, writes, data: runner.read(snap) };
}

const slot = { templateRandom: true, card: { id: 'card', archetype: 'guardian', cost: 1, rarity: 'common' } };
const tasks = {
    事件: (state, llm, n, api) => {
        const send = api.callAI;
        api.callAI = (...args) => { send(...args); return JSON.stringify(directorReply()); };
        state.events = { earlyRecruitTriggered: true };
        state.quests = { completed: [{ resolvedDay: state.clock.day - 1 }] }; // 任务链间隔内，验证普通事件的单次召回。
        return createCampEventDirector({ secondaryLlm: llm, resolveWorldInfo: emptyWorldInfo }).requestEvent({ state });
    },
    威胁: (state, llm) => createCampEventDirector({ secondaryLlm: llm }).generateDynamicThreatPlan({ state }),
    私聊: (state, llm, n) => createCampNpcInteraction({ secondaryLlm: llm }).send({ state, survivorId: 'a', playerText: `巡夜${n}` }),
    蓝图: (state, llm, n) => requestBlueprintDraft({ state, proposalText: `修建风车${n}`, proposerName: '林原',
        kind: n === 1 ? 'custom_building' : 'custom_recipe', secondaryLlm: llm }),
    环境台词: (state, llm) => createCampChatterDirector({ secondaryLlm: llm }).maybeRefresh({ state, force: true }),
    区域: (state, llm, n) => createRegionDirector({ secondaryLlm: llm }).generateRegionCandidate({ state, config: { destinations: [] },
        ring: n, free: true, clueText: `河谷${n}` }),
    初始地形: (state, llm, n) => createRegionDirector({ secondaryLlm: llm }).generateInitialTerrain({ state,
        campName: state.camp.name, terrainDesc: `山坡${n}`, storyExcerpt: '开场' }),
    敌阵: (state, llm, n) => requestSurvivalEnemies({ state, llm, encounterTitle: `路障${n}`,
        plan: { ring: n, biome: 'forest', slots: [{ name: '猎犬', tier: 1 }], pools: {}, roster: [] } }),
    尖塔: (state, llm, n) => planSpireStories(llm, { name: `码头${n}`, ring: n, biome: 'urban_ruin' }, () => true, 6000, state),
    账本: (state, llm, n, api) => {
        const send = api.callAI;
        api.callAI = (...args) => { send(...args); return '{"summary":"交接","chronicleText":"交班完成"}'; };
        return summarize(state, llm, api);
    },
    战后命名: (state, llm, n) => hydrateOfferWithLlmCards({ slots: [slot] }, { state, llm, archetype: 'guardian', biome: 'forest', encounterTitle: `遭遇${n}` }),
    商店命名: (state, llm, n) => planSpireLlmCardNames({ state, llm, archetype: 'guardian', biome: 'forest', destName: `旧镇${n}`,
        spireMap: { floors: [[{ kind: 'merchant', stock: { goods: [{ slot }] } }]] } }),
};

for (const [name, send] of Object.entries(tasks)) {
    test(`${name}：固定 system、单次 30/2、纪要和账本只进末条`, async () => {
        const systems = [];
        for (const n of [1, 2]) {
            const state = stateFor(n);
            const { llm, api, calls, queries, gates } = capture(n);
            const result = await send(state, llm, n, api);
            assert.deepEqual(gates, [{ version: 1 }], result?.reason);
            assert.equal(queries.length, 1);
            const [input] = queries;
            assert.equal(input.count, 30);
            assert.equal(input.recentTurns, 2);
            assert.ok(input.query.trim());
            assert.ok(input.query.includes(String(n)), input.query);
            assert.deepEqual(input.participants, name === '私聊' ? [`林原${n}`] : undefined);
            assert.ok(input.entities.every(value => typeof value === 'string' && value.trim()));
            assert.equal(calls.length, 1);
            const [{ messages, options }] = calls;
            assert.deepEqual(messages.map(m => m.role), ['system', 'user']);
            assert.ok(messages.every(m => Object.keys(m).sort().join() === 'content,role'));
            assert.ok(Object.keys(options).every(key => ['presetName', 'max_tokens'].includes(key)));
            systems.push(messages[0].content);
            const last = messages.at(-1).content;
            assert.ok(last.startsWith(`【召回纪要】\n昨日记录${n}\n\n【未总结程序记录】`));
            assert.equal(last.split(`完工${n}`).length, 2);
            if (name === '事件') {
                assert.match(input.query, /黄昏.*林原/);
                assert.equal(last.includes('仅供幕后'), n === 1);
            }
            if (name === '蓝图') {
                assert.match(input.query, /修建风车.*custom_.*林原.*营地/);
                assert.ok(last.includes(`本次推荐：${n === 1 ? 'custom_building' : 'custom_recipe'}`));
            }
            if (name === '区域') assert.ok(last.includes(`ring 固定为 ${n}`));
            if (name === '账本') {
                assert.match(last, /林原.*完工.*检查泵机.*净水增加/);
                assert.equal(last.split('检查泵机').length, 2);
                assert.equal(result.writes.length, 1);
            }
        }
        assert.ok(systems[0]);
        assert.equal(systems[0], systems[1]);
    });
}

test('门禁、租约、取消和切分支：召回前后不重复读快照或串发', async () => {
    const req = { system: '协议', user: '问题', recall: { query: '问题', entities: [] } };
    for (const reason of ['门禁', '取消', '切分支', '任务过期']) {
        const { host, api, calls } = capture();
        const controller = new AbortController();
        let scope = 'main', alive = true, count = 0;
        const llm = createShujukuSecondaryLlm(host, { getScopeKey: () => scope });
        if (reason === '门禁') api.zeroLayer.getSnapshot = () => ({ ok: true, value: { status: 'preparing' } });
        api.recallZeroLayerChronicles = async () => {
            count++;
            assert.ok(llm.hasInFlight());
            await assert.rejects(llm.request(req), { reason: 'secondary-llm-busy' });
            if (reason === '取消') controller.abort();
            if (reason === '切分支') scope = 'other';
            if (reason === '任务过期') alive = false;
            return empty;
        };
        await assert.rejects(llm.request(req, { signal: controller.signal, shouldStart: () => alive }),
            { reason: reason === '门禁' ? 'zero-layer-not-published' : 'request-stale' });
        assert.equal(count, reason === '门禁' ? 0 : 1);
        assert.equal(calls.length, 0);
        assert.equal(llm.hasInFlight(), false);
    }
});

test('接口缺失、异常、拒绝或结构不合法均终止；同租约后续零命中正常发送', async () => {
    const req = { system: '协议', user: '问题', recall: { query: '问题', entities: [] } };
    for (const fail of [undefined, () => { throw Error('断开'); }, () => ({ ok: false, error: { code: 'mode-disabled' } }),
        () => null, () => ({ ok: true, value: { text: '', rows: [null] } }),
        () => ({ ok: true, value: { text: '非法', rows: [{ indexCode: 'AM0001', participants: [2] }] } }),
        () => ({ ok: true, value: { text: '非法', rows: [] } })]) {
        const { llm, api, calls } = capture();
        let attempts = 0;
        api.recallZeroLayerChronicles = fail && (() => { attempts++; return fail(); });
        await assert.rejects(llm.request(req), error => error instanceof SecondaryLlmError && error.reason === 'secondary-recall-failed');
        assert.equal(attempts, fail ? 1 : 0);
        assert.equal(llm.hasInFlight(), false);
        assert.equal(calls.length, 0);
        api.recallZeroLayerChronicles = () => empty;
        await llm.request(req);
        assert.deepEqual(calls[0].messages, [{ role: 'system', content: '协议' }, { role: 'user', content: '问题' }]);
    }
});

test('M2 召回失败不触发格式重试、不写表、不推进游标', async () => {
    const state = stateFor(1);
    const { llm, api, calls } = capture();
    let count = 0;
    api.recallZeroLayerChronicles = () => { count++; return { ok: false, error: { code: 'scope-changed' } }; };
    const { warnings, writes, data } = await summarize(state, llm, api);
    assert.equal(count, 1);
    assert.deepEqual(warnings, ['secondary-recall-failed']);
    assert.deepEqual([calls, writes, data.confirmed, data.pending], [[], [], [], {}]);
    assert.equal(state.ledgerCursor.through, 0);
});

test('环境台词：迷雾真相、身份、口供、不同 NPC 私聊不进入查询与最终消息', async () => {
    const state = stateFor(1);
    state.threat = { active: { status: 'arrived', intelLevel: 0, title: '北坡尸潮', targetLabel: '密室',
        weaknessText: '火药破绽', omen: '树梢异响', archetype: 'zombie_horde' } };
    state.camp.intrigue.clues.push({ day: 3, kind: 'omen', summary: '秘密审讯' });
    for (const id of ['a', 'b']) state.chronicles.push({ day: 3, kind: 'interaction', participants: [id], title: `${id}的私聊`, overview: '秘密谈话' });
    state.chronicles.push({ day: 3, source: 'chat-clue', title: '口供矛盾', overview: '私下换岗暗号' });
    const { api, llm, queries, calls } = capture();
    api.recallZeroLayerChronicles = input => {
        queries.push(input);
        return { ok: true, value: { text: '秘密谈话', rows: [{ indexCode: 'AM0001', participants: ['卓飞'] }] } };
    };
    await tasks.环境台词(state, llm);
    assert.equal(calls.length, 1);
    assert.equal(queries.length, 1);
    assert.match(calls[0].messages.at(-1).content, /严格保密迷雾/);
    assert.doesNotMatch(JSON.stringify([queries, calls]), /北坡尸潮|密室|火药破绽|间谍|暗线|秘密审讯|的私聊|秘密谈话|口供矛盾|私下换岗暗号/);
});

test('私聊：仅六条历史居中，角色、当前问话、纪要与未总结记录不回流', async () => {
    const { llm, calls } = capture();
    const chat = createCampNpcInteraction({ secondaryLlm: llm });
    for (let i = 0; i < 5; i++) await chat.send({ state: stateFor(1), survivorId: 'a', playerText: `追问${i}` });
    const { messages } = calls.at(-1);
    assert.deepEqual(messages.slice(1, -1), [1, 2, 3].flatMap(i => [
        { role: 'user', content: `追问${i}` }, { role: 'assistant', content: '{}' },
    ]));
    assert.ok(messages.at(-1).content.endsWith('追问4'));
    assert.doesNotMatch(JSON.stringify(messages.slice(0, -1)), /追问4|昨日记录|完工1|林原1/);
});

test('数据库版本边界、召回和追加能力分别不可缺失', async () => {
    assert.equal(REQUIRED_DB_PLUGIN_VERSION, '3.1.2');
    const api = { version: '3.1.2', submitZeroLayerInput() {}, submitZeroLayerConcurrent() {},
        registerZeroLayerPromptInputTransform() {}, recallZeroLayerChronicles() {}, appendZeroLayerChronicle() {} };
    const inspect = patch => inspectDatabasePlugin({ AutoCardUpdaterAPI: { ...api, ...patch } });
    assert.equal((await inspect({})).status, 'ok');
    for (const patch of [{ version: '3.1.1' }, { recallZeroLayerChronicles: undefined }, { appendZeroLayerChronicle: undefined }]) {
        assert.equal((await inspect(patch)).status, 'outdated');
    }
});
