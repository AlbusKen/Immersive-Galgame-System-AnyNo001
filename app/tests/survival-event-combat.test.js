import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { projectSurvivalPromptInput } from '../src/survival/turn-composer.js';

const id = 'raider_scout_extort';
const title = '铁锈帮斥候在闸口叫嚣索粮';
const choices = '[surv:event-choices|闸口|勒索|advance::交涉::先问来意|settle::撤离::退守::关门]';
const oldTag = '[igs-combat:start|闸口激战|探子*2||普通]';
const ending = `探子离开了。[surv:event-resolve|${id}|事态平息]`;
const scope = { sessionId: 'gate', branchId: 'main' };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(fn) {
    for (let i = 0; i < 150; i++) {
        if (fn()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(`未完成：${fn}`);
}
function setupDom(t) {
    const { window } = new JSDOM('<!doctype html><div id="chat"></div>', { url: 'http://localhost/' });
    window.SillyTavern = { getContext: () => ({ chatId: 'gate', name1: '林野', chat: [] }) };
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    // 只测 DOM 和事件；跳过 jsdom 对整套阅读器主题样式的解析。
    const create = window.document.createElement.bind(window.document);
    window.document.createElement = (name, ...args) => {
        const element = create(name, ...args);
        if (name === 'style') element.type = 'text/plain';
        return element;
    };
    window.scrollTo = () => {};
    return window;
}

for (const [runtimeMode, segment, auto] of [['', true, true], ['survival', false, true], ['survival', true, false]]) {
    test(`阅读器末页：${runtimeMode || '普通 IGS'} segment=${segment} auto=${auto}`, t => {
        const win = setupDom(t);
        const session = createSurvivalCombatSession({ combatId: 'reader', playerName: '林野', enemyName: '探子' });
        const host = createIgsReaderHost({ global: win, runtimeMode,
            isEventSegmentFloor: ordinal => segment && ordinal === 2,
            getCombatSession: () => session,
            getIllustrationSource: messageId => ({ messageId, isAi: true, isLatest: true, chatId: 'gate', text: oldTag }),
            getUnifiedSettings: () => ({ bridge: {}, readerSettings: { titleScreen: false, combatExpansion: { enabled: true, kind: 'combat' } } }),
        });
        t.after(() => { host.destroy(); session.dispose(); win.close(); });
        const result = host.openReader({ raw: `有人持刀冲向大门。${oldTag}`, messageId: 2, startAtEnd: true, skipTitle: true, mode: 'pc' });
        assert.ok(result.ok);
        assert.equal(Boolean(win.document.querySelector('#igs-overlay #igs-combat-panel')), auto);
    });
}

async function runtime(t, opening = `探子盯着大门。${choices}`) {
    const win = setupDom(t);
    const input = formatTurnBlock({ batchId: 'gate-start', ops: [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'gate', protagonist: { name: '林野', occupation: '退役工兵' } },
        { v: 1, op: 'camp-establish', campName: '旧砖窑营地' },
    ] }).block;
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null, input, body: '刚刚踏入废土。' }];
    const requests = [];
    win.AutoCardUpdaterAPI = {
        async submitZeroLayerConcurrent(input, opts) {
            const request = Promise.withResolvers();
            requests.push({ input, opts, ...request });
            return requests.length === 1 ? { ok: true, body: opening, ...scope } : request.promise;
        },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const ordinal = turns.length + 1;
            const turnId = `t${ordinal}`;
            turns.push({ turnId, ordinal, input, body, parentTurnId: turns.at(-1).turnId });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() {
                return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: turns.length,
                    headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body, status: 'published', snapshotToken: `s${turns.length}` } };
            },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: win, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: validateSurvivalConfig(buildSampleSurvivalConfig()).value, autoEnterSurvivalUi: false, autoAttachExplorationPill: false });
    t.after(async () => { await api.shutdown(); win.close(); });
    await api.replayCampWithDrafts();
    await api.segmentRunner.start('camp-event', id, { title, badgeLabel: '探子勒索', playerText: '去闸口。' });
    const opened = await api.openImmersiveCampEvent('opening', id);
    assert.equal(opened.ok, true, opened.reason);
    const doc = win.document;
    const reader = () => doc.querySelector('#igs-overlay');
    const current = () => api.getState().igsUi.activeReader?.snapshot?.messageId;
    const decision = type => reader()?.querySelector(`[data-choice-type="${type}"]`);
    const record = () => api.segmentRunner.getState(id);
    return { api, doc, reader, current, decision, record, requests, turns };
}

test('长自定义文本仅发给模型；留在阅读器等下一幕，失败原地重试，成功自动接续', async t => {
    const { api, reader, current, record, requests, turns, decision } = await runtime(t);
    const before = reader();
    const text = '我拿起喇叭，向两个探子说明情况。'.repeat(50);
    const flight = api.submitReaderInput(text);
    await until(() => requests.length === 2);
    assert.equal(reader(), before);
    assert.equal(requests[1].input, text);
    assert.equal(record().pendingAction.text, text);
    assert.equal(api.segmentRunner.getProtagonistLockInfo().pendingActionSummary, title);
    const busy = api.campPanel.getProtagonistBusyLock((await api.replayCampWithDrafts()).preview);
    assert.ok(busy.message.includes(`正在应对：${title}`));
    assert.ok(reader().querySelector('#igs-send-status'));
    assert.ok(reader().classList.contains('igs-awaiting-reply'));
    assert.equal(decision('advance'), null);
    requests[1].resolve({ ok: false, message: '信号中断' });
    assert.equal((await flight).ok, false);
    assert.equal(reader(), before);
    assert.ok(!reader().classList.contains('igs-awaiting-reply'));
    assert.match(reader().querySelector('[data-sh-event-dock="failed"]').textContent, /信号中断/);
    reader().querySelector('[data-sh-action="retry-event-segment"]').click();
    await until(() => requests.length === 3);
    assert.equal(requests[2].input, text);
    requests[2].resolve({ ok: true, body: `探子放下铁桶。${choices}`, ...scope });
    await until(() => current() === 3);
    assert.equal(record().phase, 'viewing');
    assert.equal(turns.length, 3);
    assert.ok(!reader().classList.contains('igs-awaiting-reply'));
});

test('推进后主动关闭不取消生成；营地「继续最新剧情」选择未提交事件段而非开局楼', async t => {
    const { api, reader, current, doc, requests, record, turns } = await runtime(t);
    const action = api.survivalIgsHud.getEventStageOverlay().onSubmitAction({ kind: 'choice', choiceIdx: 0 });
    await until(() => requests.length === 2);
    assert.equal(api.segmentRunner.getProtagonistLockInfo().pendingActionSummary, '交涉');
    assert.match(api.campPanel.getProtagonistBusyLock((await api.replayCampWithDrafts()).preview).message, /正在进行「交涉」/);
    reader().querySelector('[data-act="close"]').click();
    await until(() => !current());
    requests[1].resolve({ ok: true, body: `探子退到门外。${choices}`, ...scope });
    await action;
    assert.equal(record().phase, 'segment-ready');
    assert.equal(turns.length, 2);
    assert.ok(!current());
    await api.openCampMain();
    doc.querySelector('[data-camp-action="open-story-archive"]').click();
    await until(() => doc.querySelector('[data-camp-action="open-reader"]'));
    doc.querySelector('[data-camp-action="open-reader"]').click();
    await until(() => current() === 3);
    assert.equal(record().phase, 'viewing');
});

test('生成中由营地重进停在当前段，等到下一段 ready 自动进入第一页', async t => {
    const { api, reader, current, requests, record, doc } = await runtime(t);
    const flight = api.submitReaderInput('我拒绝。');
    await until(() => requests.length === 2);
    reader().querySelector('[data-act="close"]').click();
    await until(() => !current());
    await api.openCampMain();
    doc.querySelector('[data-camp-action="open-story-archive"]').click();
    await until(() => doc.querySelector('[data-camp-action="open-reader"]'));
    doc.querySelector('[data-camp-action="open-reader"]').click();
    await until(() => reader()?.classList.contains('igs-awaiting-reply'));
    assert.equal(current(), 2);
    const body = `第一幕，探子砸门。\n[igs-char:探子|愤怒|给我开门！]\n第二幕，天色渐暗。\n${choices}`;
    requests[1].resolve({ ok: true, body, ...scope });
    await flight;
    assert.equal(current(), 3);
    assert.equal(record().phase, 'viewing');
    const { content } = api.getState().igsUi.activeReader.snapshot;
    assert.equal(content.currentIndex, 0);
    assert.ok(content.segments.length > 1);
    assert.equal(reader().querySelector('[data-sh-event-dock]'), null);
});

test('事件迎战同步显示整备，失败保留原选项且不会自动重发', async t => {
    const { api, doc, decision } = await runtime(t, `探子举枪。${oldTag}${choices}`);
    await until(() => decision('combat'));
    const flight = Promise.withResolvers();
    const open = t.mock.method(api.survivalCombatHost, 'open', () => flight.promise);
    const fight = decision('combat');
    fight.click();
    assert.equal(doc.querySelector('[data-event-transition]').textContent, '整备中…');
    assert.equal(decision('combat'), null);
    fight.click();
    await until(() => open.mock.callCount() > 0);
    await api.survivalIgsHud.refresh();
    assert.equal(doc.querySelector('[data-event-transition]').textContent, '整备中…');
    flight.resolve({ ok: false, message: '战场暂不可用' });
    await until(() => decision('combat'));
    assert.equal(doc.querySelector('[data-event-transition]'), null);
    assert.match(doc.querySelector('[data-survival-event-dock-slot] [role="alert"]').textContent, /战场暂不可用/);
    assert.equal(open.mock.callCount(), 1);
    open.mock.mockImplementation(async () => { throw new Error('装填中断'); });
    decision('combat').click();
    await until(() => decision('combat'));
    assert.equal(doc.querySelector('[data-event-transition]'), null);
    assert.match(doc.querySelector('[data-survival-event-dock-slot] [role="alert"]').textContent, /装填中断/);
    assert.equal(open.mock.callCount(), 2);
});

for (const outcome of ['victory', 'defeat']) {
    test(`营地事件战斗 ${outcome}，战报只注入一次，结局自动接上`, async t => {
        const { api, doc, current, decision, requests, record } = await runtime(t,
            '探子举枪。[surv:event-choices|闸口|勒索|combat::拔枪迎战::掩护门卫::闸口激战::探子*1::普通|settle::撤离::退守::关门]');
        const host = api.survivalCombatHost;
        await until(() => decision('combat'));
        decision('combat').click();
        assert.equal(doc.querySelector('[data-event-transition]').textContent, '整备中…');
        await until(() => host.getState().open);
        assert.equal(doc.querySelector('[data-event-transition]'), null);
        const session = host.getSession();
        assert.equal(session.start().ok, true);
        if (outcome === 'victory') assert.ok(session.autoPlay().ok);
        else {
            for (let turn = 0; turn < 80 && session.state().status === 'battle'; turn++) {
                assert.ok(session.act({ type: 'end-turn' }).ok);
            }
        }
        assert.equal(session.state().battle.outcome, outcome);
        const finish = () => session.finish({ allowIncompleteFlip: true });
        const [first, duplicate] = await Promise.all([finish(), finish()]);
        assert.equal(first.ok, true, first.reason);
        assert.equal(duplicate.reportOp.reportId, first.reportOp.reportId);
        host.close();
        await until(() => requests.length === 2);
        assert.ok(projectSurvivalPromptInput(requests[1].input).includes(outcome));
        requests[1].resolve({ ok: true, body: ending, ...scope });
        await until(() => current() === 3);
        assert.equal(record().isConclusionSegment, true);
        assert.equal(requests.length, 2);
        const view = await api.replayCampWithDrafts({ force: true });
        assert.deepEqual(view.preview.combatLedger.reports.map(r => r.outcome), [outcome]);
    });
}

test('旧开战标签只进末页选项；关闭未结算战斗可再迎战，撤退后按战报写结局', async t => {
    const { api, reader, current, decision, requests, record, turns } = await runtime(t, `探子举枪。${oldTag}${choices}`);
    assert.equal(reader().querySelector('#igs-combat-panel'), null);
    await until(() => decision('combat'));
    assert.ok(decision('advance'));
    assert.ok(decision('settle'));
    const host = api.survivalCombatHost;
    decision('combat').click();
    await until(() => host.getState().open);
    assert.deepEqual(host.getState().eventSegment, { eventId: id, segmentIndex: 1, scopeKey: 'gate|main' });
    host.close();
    await tick();
    assert.equal(current(), 2);
    assert.equal(requests.length, 1);
    assert.equal(record().phase, 'viewing');
    decision('combat').click();
    await until(() => host.getState().open);
    const session = host.getSession();
    assert.ok(session.start().ok);
    const result = await session.finish();
    assert.ok(result.ok, result.reason);
    host.close();
    await until(() => requests.length === 2);
    assert.equal(result.reportOp.outcome, 'flee');
    assert.match(projectSurvivalPromptInput(requests[1].input), /续写事件结局[\s\S]*flee/);
    assert.ok(reader().classList.contains('igs-awaiting-reply'));
    requests[1].resolve({ ok: true, body: ending, ...scope });
    await until(() => current() === 3);
    assert.equal(record().isConclusionSegment, true);
    assert.equal(record().segments.at(-1).reportId, result.reportOp.reportId);
    assert.ok(turns.at(-1).input.includes(result.reportOp.reportId));
    assert.equal(requests.length, 2);
});
