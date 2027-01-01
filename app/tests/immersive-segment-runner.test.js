import test from 'node:test';
import assert from 'node:assert/strict';

import {
    SEGMENT_PHASES,
    SEGMENT_RUNNER_STORAGE_PREFIX,
    createImmersiveSegmentRunner,
    parseSegmentOutcome,
} from '../src/survival/immersive-segment-runner.js';
import {
    parseBodySurvivalTags,
    parseEventChoiceSegment,
    parseEventChoicesTag,
    replayJournal,
} from '../src/survival/turn-journal/replay.js';

function createMemStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
        keys() {
            return [...map.keys()];
        },
    };
}

test('combat choice replay retains encounter data; invalid armies are not settle choices', () => {
    const body = '铁桶被踢倒。\n[surv:event-choices|闸口|勒索|advance::交涉::先问来意|combat::拔枪迎战::掩护门卫::闸口激战::探子*2::精英|settle::撤离::退守::关门]';
    const replayed = replayJournal([{ turnId: 't1', parentTurnId: null, ordinal: 1, input: 'hi', body }]);
    const parsed = replayed.bodyTags[0].parsed.choices;
    assert.deepEqual(parsed.map(c => c.type), ['advance', 'combat', 'settle']);
    assert.deepEqual(parsed[1].encounter, { encounter: '闸口激战', enemies: [{ name: '探子', count: 2 }], allies: [], tier: 'elite' });
    assert.equal(parseEventChoiceSegment('combat::开战::迎敌::门口::探子*99::首领'), null);
    assert.deepEqual(parseSegmentOutcome(`${body}[igs-combat:start|旧标签|斥候||普通]`).choices, parsed);
});

for (const kind of ['camp-event', 'expedition']) {
    test(`${kind}: old combat tag is offered at the dock, including on restore`, async () => {
        const storage = createMemStorage();
        const body = '闸口。\n[igs-combat:start|夜袭|狼*2||首领]\n[surv:event-choices|营门|勒索|advance::交涉::询问]';
        const opts = { storage, getScopeKey: () => 'old|main', submitSegment: async () => ({ ok: true, body }),
            commitSegment: async () => ({ ok: true, turnId: 't2', ordinal: 2 }) };
        const runner = createImmersiveSegmentRunner(opts);
        await runner.start(kind, 'gate', { title: '营门' });
        await runner.openSegment('gate');
        const choices = runner.getState('gate').choices;
        assert.deepEqual(choices.map(c => c.type), ['advance', 'combat']);
        const key = SEGMENT_RUNNER_STORAGE_PREFIX + 'old|main';
        const snapshot = JSON.parse(storage.getItem(key));
        snapshot.records.gate.choices.pop();
        storage.setItem(key, JSON.stringify(snapshot));
        const restored = createImmersiveSegmentRunner(opts);
        const choice = restored.getState('gate').choices[1];
        assert.equal(choice.encounter.tier, 'boss');
        assert.equal((await restored.chooseOption('gate', choice.id)).mode, 'combat');
        assert.equal(restored.getState('gate').phase, 'viewing');
        assert.equal(restored.getState('gate').segments[0].body, body);
    });
}

for (const outcome of ['victory', 'defeat', 'flee']) {
    test(`camp combat ${outcome}: a report advances once, including concurrent delivery and reload`, async () => {
        const storage = createMemStorage();
        const reports = [];
        const opts = { storage, getScopeKey: () => 'camp|main', submitSegment: async ({ action }) => {
            if (action) reports.push(action.reportId);
            return { ok: true, body: action ? `[surv:event-resolve|gate|${outcome}]` : '[igs-combat:start|闸口|探子||普通]' };
        }, commitSegment: async () => ({ ok: true, ordinal: 2, turnId: 't2' }) };
        const runner = createImmersiveSegmentRunner(opts);
        await runner.start('camp-event', 'gate', { title: '闸口' });
        await runner.openSegment('gate');
        const advance = target => target.submitCustomAction('gate', '战后续写', { reportId: `rep_${outcome}` });
        await Promise.all([advance(runner), advance(runner)]);
        const restored = createImmersiveSegmentRunner(opts);
        assert.equal((await advance(restored)).duplicate, true);
        assert.deepEqual(reports, [`rep_${outcome}`]);
        assert.equal(restored.getState('gate').pendingResolution.summary, outcome);
    });
}

test('replay.js: backward-compatible event-choices parsing (legacy formats default to settle, new formats parse advance/settle & aliases)', () => {
    // 1. 旧格式 2 字段（无类型前缀）→ 缺省为 settle
    const legacy2 = '[igs-scene:药棚|夜晚|微雨]\n争执爆发。\n[surv:event-choices|药箱前的争执|药箱争执|按伤势优先分药::先救重伤员并给老陶补记功劳|平分并封存暗格::各自留一半，由营长统一看管]';
    const parsed2 = parseEventChoicesTag(legacy2);
    assert.ok(parsed2);
    assert.equal(parsed2.title, '药箱前的争执');
    assert.equal(parsed2.badgeLabel, '药箱争执');
    assert.equal(parsed2.choices.length, 2);
    assert.equal(parsed2.choices[0].type, 'settle');
    assert.equal(parsed2.choices[0].explicitType, false);
    assert.equal(parsed2.choices[0].label, '按伤势优先分药');
    assert.equal(parsed2.choices[0].desc, '先救重伤员并给老陶补记功劳');
    assert.equal(parsed2.choices[1].type, 'settle');

    // 2. 旧格式 4 字段（含预制结果与数值摘要）→ 缺省为 settle
    const legacy4 = '[surv:event-choices|北门警讯|北门警讯|情报反制伏击::借情报先手设伏::尖桩刺穿潜伏斥候退路，对方丢下补给箱。::废铁-2,士气+3,威胁-4|稳守围墙::全员戒备等待天亮::众人轮班守到拂晓，斥候知难而退。::士气+1]';
    const parsed4 = parseEventChoicesTag(legacy4);
    assert.equal(parsed4.choices.length, 2);
    assert.equal(parsed4.choices[0].type, 'settle');
    assert.equal(parsed4.choices[0].explicitType, false);
    assert.equal(parsed4.choices[0].presetOutcome, '尖桩刺穿潜伏斥候退路，对方丢下补给箱。');
    assert.equal(parsed4.choices[0].presetEffectsSpec, '废铁-2,士气+3,威胁-4');
    assert.equal(parsed4.choices[0].intelAdvantage, true);

    // 3. 旧格式无标题头（直接是选项）
    const legacyNoHeader = '[surv:event-choices|直接谈判::表明诚意交换情报::双方达成短暂默契。::士气+2|果断驱离::鸣枪示警赶走来客]';
    const parsedNoHeader = parseEventChoicesTag(legacyNoHeader);
    assert.equal(parsedNoHeader.title, '');
    assert.equal(parsedNoHeader.choices.length, 2);
    assert.equal(parsedNoHeader.choices[0].label, '直接谈判');
    assert.equal(parsedNoHeader.choices[0].type, 'settle');

    // 4. 新格式混合 advance / settle 与中文/键值别名与全角分隔符
    const mixedBody = [
        '[igs-scene:地下配电室|黄昏|阴沉]',
        '铁门后传来微弱敲击声。',
        '[surv:event-choices|配电室暗门|配电暗门|advance::撬开暗门深入查探::顺着敲击声摸清里面是谁::我拿撬棍抵住门缝，示意老陶掩护并推开暗门|settle::焊死铁门直接撤回::避免夜长梦多立刻封堵::你们焊死暗门撤回营地，虽然留下悬念但保住了全员安全。::废铁-1,士气+1|推进::先隔门试探问话::确认对方身份再决定是否开门|type=settle::留哨盯防并记档::派人轮班监视，自己先回营处理杂务::你在门外布下警戒线后返回据点。::士气+2]',
    ].join('\n');
    const allTags = parseBodySurvivalTags(mixedBody);
    const choiceTag = allTags.find((t) => t.kind === 'event-choices');
    assert.ok(choiceTag?.parsed);
    const { choices } = choiceTag.parsed;
    assert.equal(choices.length, 4);

    assert.equal(choices[0].type, 'advance');
    assert.equal(choices[0].explicitType, true);
    assert.equal(choices[0].label, '撬开暗门深入查探');
    assert.equal(choices[0].desc, '顺着敲击声摸清里面是谁');
    assert.equal(choices[0].actionText, '我拿撬棍抵住门缝，示意老陶掩护并推开暗门');
    assert.equal(choices[0].presetOutcome, '');

    assert.equal(choices[1].type, 'settle');
    assert.equal(choices[1].explicitType, true);
    assert.equal(choices[1].label, '焊死铁门直接撤回');
    assert.equal(choices[1].presetOutcome, '你们焊死暗门撤回营地，虽然留下悬念但保住了全员安全。');
    assert.equal(choices[1].presetEffectsSpec, '废铁-1,士气+1');

    assert.equal(choices[2].type, 'advance');
    assert.equal(choices[2].explicitType, true);
    assert.equal(choices[2].label, '先隔门试探问话');

    assert.equal(choices[3].type, 'settle');
    assert.equal(choices[3].explicitType, true);
    assert.equal(choices[3].label, '留哨盯防并记档');

    // 5. 全角标签与中文双冒号兼容
    const fullWidth = '【surv:event-choices｜旧车站｜旧车站｜type=advance：：翻越护栏进站台：：寻找医疗车厢｜结算：：就地收队返营：：带走站前拾得的补给：：小队整理背包原路撤离。：：口粮+2】';
    const parsedFw = parseEventChoicesTag(fullWidth);
    assert.equal(parsedFw.title, '旧车站');
    assert.equal(parsedFw.choices.length, 2);
    assert.equal(parsedFw.choices[0].type, 'advance');
    assert.equal(parsedFw.choices[1].type, 'settle');
    assert.equal(parsedFw.choices[1].presetEffectsSpec, '口粮+2');

    // 6. 单段解析边界：仅有 1 个字段时不误判为类型前缀
    const lone = parseEventChoiceSegment('推进', 0);
    assert.equal(lone.type, 'settle');
    assert.equal(lone.explicitType, false);
    assert.equal(lone.label, '推进');

    // 7. event-resolve 与 exp-return 在 replayJournal 中保持正常解析
    const resolveTags = parseBodySurvivalTags('尘埃落定。[surv:event-resolve|ev_1|纠纷平息][surv:exp-return|exp_1|满载返营]');
    assert.equal(resolveTags.length, 2);
    assert.equal(resolveTags[0].kind, 'event-resolve');
    assert.deepEqual(resolveTags[0].parts, ['ev_1', '纠纷平息']);
    assert.equal(resolveTags[1].kind, 'exp-return');
    assert.deepEqual(resolveTags[1].parts, ['exp_1', '满载返营']);

    const replayed = replayJournal([
        { turnId: 't1', parentTurnId: null, ordinal: 1, input: 'hi', body: mixedBody },
    ]);
    assert.ok(replayed.bodyTags.some((t) => t.kind === 'event-choices' && t.parsed?.choices?.length === 4));
});

test('immersive-segment-runner: full multi-segment lifecycle (opening -> advance -> custom -> conclusion -> resolved) and protagonist lock', async () => {
    const storage = createMemStorage();
    const phasesSeen = [];
    const submitted = [];
    const committed = [];
    let clock = 1000;

    const bodies = [
        '[igs-scene:药棚]\n第一段开篇。\n[surv:event-choices|药箱争执|药箱争执|advance::追问药盒来源::顺着批号追查老陶的线索|settle::当场平分::立即平分收场::两人各自拿走一半。::士气+1]',
        '[igs-scene:暗格]\n第二段深入调查。\n[surv:event-choices|药箱争执|药箱争执|advance::清点暗格账本::核对过往出入库记录|settle::就此作罢::保留体面不再追问::你合上箱盖不再追究。::士气+1]',
        '[igs-scene:砖窑院内]\n第三段真相大白并结案。[surv:morale|+3|妥善化解][surv:event-resolve|ev_med|查明真相并平息争执]',
    ];

    const runner = createImmersiveSegmentRunner({
        storage,
        getScope: () => ({ sessionId: 'sess-1', branchId: 'main' }),
        now: () => (clock += 100),
        submitSegment: async (req) => {
            submitted.push(req);
            const body = bodies[req.segmentIndex - 1];
            return { ok: true, body, sessionId: 'sess-1', branchId: 'main' };
        },
        commitSegment: async (req) => {
            committed.push(req);
            return { ok: true, turnId: `turn_${req.segmentIndex}`, ordinal: req.segmentIndex };
        },
    });

    runner.subscribe((ev) => {
        phasesSeen.push(`${ev.event}:${ev.record?.phase || 'none'}:lock=${ev.protagonistLocked}`);
    });

    // 营地事件静默预生成（pregenerate: true）：段 1 处于 segment-ready 时玩家尚未「前往」，不锁主角
    const r1 = await runner.start('camp-event', 'ev_med', {
        pregenerate: true,
        playerText: '查看药棚争执',
        turnPrompts: [{ position: 'system', content: '事件开篇引导' }],
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(r1.record.segmentIndex, 1);
    assert.equal('maxSegments' in r1.record, false);
    assert.equal('isFinalSegment' in r1.record, false);
    assert.equal(r1.choices.length, 2);
    assert.equal(r1.choices[0].type, 'advance');
    assert.equal(r1.choices[1].type, 'settle');
    assert.equal(runner.isProtagonistLocked(), false);
    assert.equal(committed.length, 0);

    // 玩家点击「前往」打开第 1 段 → commitSegment 被调用，转 viewing，主角从此全程锁定
    const o1 = await runner.openSegment('ev_med');
    assert.equal(o1.ok, true);
    assert.equal(o1.phase, SEGMENT_PHASES.VIEWING);
    assert.equal(o1.turnId, 'turn_1');
    assert.equal(committed.length, 1);
    assert.equal(committed[0].expectedSessionId, 'sess-1');
    assert.equal(committed[0].expectedBranchId, 'main');
    assert.equal(runner.isProtagonistLocked(), true);

    // 选择推进类选项 → processing → generating → segment-ready（第 2 段），期间（含待继续观看）全程锁定
    const r2 = await runner.chooseOption('ev_med', 'choice_1', {
        turnPrompts: [{ position: 'depth', depth: 0, content: '推进提醒' }],
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.mode, 'advance');
    assert.equal(r2.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(r2.record.segmentIndex, 2);
    assert.equal(runner.isProtagonistLocked(), true, 'segment-ready（待继续观看）期间主角必须保持锁定');
    assert.equal(runner.getProtagonistLockInfo().phase, SEGMENT_PHASES.SEGMENT_READY);

    // 打开第 2 段 → viewing
    const o2 = await runner.openSegment('ev_med');
    assert.equal(o2.ok, true);
    assert.equal(o2.phase, SEGMENT_PHASES.VIEWING);
    assert.equal(committed.length, 2);

    // 提交自定义行动 → 生成第 3 段（带 [surv:event-resolve|...] 结案标签）→ segment-ready(isConclusionSegment=true)
    const r3 = await runner.submitCustomAction('ev_med', '把药盒批号拿给许蘅和老陶一起核对，公开说明真相');
    assert.equal(r3.ok, true);
    assert.equal(r3.mode, 'custom');
    assert.equal(r3.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(r3.isConclusionSegment, true);
    assert.equal(r3.pendingResolution.kind, 'event-resolve');
    assert.equal(r3.pendingResolution.targetId, 'ev_med');
    assert.equal(r3.pendingResolution.summary, '查明真相并平息争执');
    assert.equal(r3.pendingResolution.settlementTags.length, 1);
    assert.equal(r3.choices.length, 0);
    assert.equal(runner.isProtagonistLocked(), true);

    // 打开结案段 → viewing，玩家点击结束 confirmResolution → resolved，主角解锁
    const o3 = await runner.openSegment('ev_med');
    assert.equal(o3.ok, true);
    assert.equal(o3.phase, SEGMENT_PHASES.VIEWING);
    assert.equal(o3.isConclusionSegment, true);
    assert.equal(runner.isProtagonistLocked(), true);

    const done = runner.confirmResolution('ev_med');
    assert.equal(done.ok, true);
    assert.equal(done.phase, SEGMENT_PHASES.RESOLVED);
    assert.equal(done.resolution.mode, 'narrative-tag');
    assert.equal(done.resolution.summary, '查明真相并平息争执');
    assert.equal(runner.isProtagonistLocked(), false);
    assert.equal(runner.listActive().length, 0);

    // 核对完整状态轨迹包含 processing 与 generating
    assert.ok(phasesSeen.some((s) => s.startsWith('processing:processing:lock=true')));
    assert.ok(phasesSeen.some((s) => s.startsWith('generating:generating:lock=true')));
    assert.ok(phasesSeen.some((s) => s.startsWith('segment-ready:segment-ready:lock=true')));
    assert.ok(phasesSeen.some((s) => s.startsWith('resolved:resolved:lock=false')));
    assert.equal(submitted.length, 3);
    assert.equal(submitted[0].signal instanceof AbortSignal, true);
});

test('immersive-segment-runner: settle option resolves immediately without triggering next generation', async () => {
    const storage = createMemStorage();
    let submitCount = 0;

    const runner = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-settle',
        branchId: 'main',
        submitSegment: async () => {
            submitCount += 1;
            return {
                ok: true,
                body: '大门外有人求药。[surv:event-choices|门外求药|门外求药|advance::出营跟去查看::核实对方的营地位置|settle::赠出一份草药::直接给药换取情报::对方感激不尽，留下周边巡逻路线后离开。::药品-1,士气+2]',
            };
        },
        commitSegment: async () => ({ ok: true, turnId: 't1', ordinal: 1 }),
    });

    await runner.start('camp-event', 'ev_gift', { playerText: '前往大门查看' });
    assert.equal(runner.isProtagonistLocked(), true);
    await runner.openSegment('ev_gift');

    const res = await runner.chooseOption('ev_gift', 'choice_2');
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'settle');
    assert.equal(res.phase, SEGMENT_PHASES.RESOLVED);
    assert.equal(res.resolution.mode, 'preset-settle');
    assert.equal(res.resolution.label, '赠出一份草药');
    assert.equal(res.resolution.presetOutcome, '对方感激不尽，留下周边巡逻路线后离开。');
    assert.equal(res.resolution.presetEffectsSpec, '药品-1,士气+2');
    assert.equal(submitCount, 1, '结算类选项不得触发后台生成下一段');
    assert.equal(runner.isProtagonistLocked(), false);
    assert.equal(runner.listActive().length, 0);
});

test('immersive-segment-runner: 营地和探险越过原上限后仍可推进，只有主动收束才要求结案', async () => {
    const requests = [];
    const runner = createImmersiveSegmentRunner({
        storage: createMemStorage(),
        sessionId: 'sess-limit',
        branchId: 'main',
        buildTurnRequest: ({ segmentIndex, action }) => ({
            playerText: action?.text || `第${segmentIndex}段行动`,
            turnPrompts: [{ position: 'system', content: action?.kind === 'conclude' ? '必须输出结案标签' : '继续展开' }],
        }),
        submitSegment: async (req) => {
            requests.push(req);
            if (req.kind === 'camp-event') {
                return {
                    ok: true,
                    body: `营地事件第${req.segmentIndex}段。[surv:event-choices|久拖事件|久拖事件|advance::继续僵持::试图拖到下一段|settle::强行收尾::直接拍板结束::众人散去。::士气+1]`,
                };
            }
            if (req.action?.kind !== 'conclude') {
                return {
                    ok: true,
                    body: `探险第${req.segmentIndex}段。[surv:event-choices|旧医院|旧医院|advance::继续向深处推进::探索下一层楼]`,
                };
            }
            return {
                ok: true,
                body: '探险收束，小队安全回到营地。[surv:res|药品|+3|搜索收获][surv:exp-return|exp_hosp|满载药品安全返营]',
            };
        },
        commitSegment: async (req) => ({ ok: true, turnId: `t_${req.id}_${req.segmentIndex}`, ordinal: req.segmentIndex }),
    });

    // 第 6 段后仍有推进项，也可提交自定义行动。
    await runner.start('camp-event', 'ev_cap');
    for (let seg = 1; seg <= 6; seg += 1) {
        const opened = await runner.openSegment('ev_cap');
        assert.equal(opened.ok, true);
        assert.equal(opened.phase, SEGMENT_PHASES.VIEWING);
        const next = await runner.chooseOption('ev_cap', 'choice_1');
        assert.equal(next.ok, true);
        assert.equal(next.phase, SEGMENT_PHASES.SEGMENT_READY);
        assert.deepEqual(next.choices.map(c => c.type), ['advance', 'settle']);
    }
    const custom = await runner.submitCustomAction('ev_cap', '再拖一段');
    assert.equal(custom.ok, true);
    assert.equal(custom.segment.segmentIndex, 8);
    await runner.openSegment('ev_cap');
    const pending = await runner.requestConclusion('ev_cap');
    assert.equal(pending.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(pending.segment.fastForwardSummary, '营地事件第9段。');
    assert.equal(pending.forceResolveRequired, true);
    assert.equal(pending.forceResolveDiagnostic.code, 'conclusion-without-resolution');
    assert.equal(pending.forceResolveDiagnostic.expectedTag, 'event-resolve');
    assert.equal(pending.record.resolution, null, '不得擅自伪造结案结果');
    assert.deepEqual(pending.choices, []);
    assert.doesNotMatch(pending.segment.body, /event-choices/);
    assert.equal(requests.length, 9);
    assert.deepEqual(requests.map(r => r.action?.kind === 'conclude'), [...Array(8).fill(false), true]);
    assert.equal(requests.at(-1).turnPrompts[0].content, '必须输出结案标签');
    assert.equal(runner.confirmResolution('ev_cap').reason, 'no-pending-conclusion');

    // 只接入一次，缺标签不能走普通确认，也不能继续推进。
    const openFinal = await runner.openSegment('ev_cap');
    assert.equal(openFinal.ok, true);
    assert.equal(openFinal.phase, SEGMENT_PHASES.VIEWING);
    assert.equal((await runner.submitCustomAction('ev_cap', '继续')).reason, 'segment-already-concluded');
    assert.equal(openFinal.segment.committed, true);
    const openFinalAgain = await runner.openSegment('ev_cap');
    assert.equal(openFinalAgain.reason, 'segment-not-openable');
    assert.equal(openFinalAgain.record.segments.at(-1).ordinal, 9);
    assert.equal(runner.isProtagonistLocked(), true);

    // 强制结案必须由调用方明确给出 summary/outcome，空载荷被拒绝
    const badForce = runner.forceResolve('ev_cap', {});
    assert.equal(badForce.ok, false);
    assert.equal(badForce.reason, 'missing-force-resolution-payload');

    // 显式强制结案成功，保留诊断记录并解锁主角
    const okForce = runner.forceResolve('ev_cap', { summary: '营长强行终止争执并恢复值守', outcome: 'manual-force-close' });
    assert.equal(okForce.ok, true);
    assert.equal(okForce.phase, SEGMENT_PHASES.RESOLVED);
    assert.equal(okForce.record.forceResolved, true);
    assert.equal(okForce.resolution.mode, 'force-resolved');
    assert.equal(okForce.resolution.diagnostic.code, 'conclusion-without-resolution');
    assert.equal(runner.isProtagonistLocked(), false);

    requests.length = 0;
    await runner.start('expedition', 'exp_hosp');
    assert.equal('maxSegments' in runner.getState('exp_hosp'), false);
    assert.equal(runner.isProtagonistLocked(), true, '探险从第 1 段起即锁定主角');
    for (let seg = 1; seg <= 10; seg += 1) {
        await runner.openSegment('exp_hosp');
        const next = await runner.chooseOption('exp_hosp', 'choice_1');
        assert.equal(next.ok, true);
        assert.equal(next.phase, SEGMENT_PHASES.SEGMENT_READY);
        assert.equal(next.isConclusionSegment, false);
        assert.equal(next.choices[0].type, 'advance');
    }
    await runner.openSegment('exp_hosp');
    const end = await runner.requestConclusion('exp_hosp');
    assert.equal(end.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(end.isConclusionSegment, true);
    assert.equal(end.pendingResolution.kind, 'exp-return');
    assert.equal(end.pendingResolution.targetId, 'exp_hosp');
    assert.equal(requests.length, 12);
    assert.deepEqual(requests.map(r => r.action?.kind === 'conclude'), [...Array(11).fill(false), true]);
    assert.equal(requests.at(-1).turnPrompts[0].content, '必须输出结案标签');

    await runner.openSegment('exp_hosp');
    const expDone = runner.confirmResolution('exp_hosp');
    assert.equal(expDone.ok, true);
    assert.equal(expDone.phase, SEGMENT_PHASES.RESOLVED);
    assert.equal(runner.isProtagonistLocked(), false);
});

test('immersive-segment-runner: failure never auto-resubmits; only explicit retry() resends same segment snapshot', async () => {
    const storage = createMemStorage();
    let callCount = 0;
    const calls = [];

    const runner = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-retry',
        branchId: 'main',
        submitSegment: async (req) => {
            callCount += 1;
            calls.push(req);
            if (callCount === 1) {
                throw new Error('upstream 502 bad gateway');
            }
            if (callCount === 2) {
                return {
                    ok: true,
                    body: '开篇成功。[surv:event-choices|夜巡|夜巡|advance::追查脚印::沿着雪地脚印排查]',
                };
            }
            if (callCount === 3) {
                return { ok: false, reason: 'timeout', message: '请求超时' };
            }
            return {
                ok: true,
                body: '第2段恢复成功。[surv:event-resolve|ev_patrol|排查完毕]',
            };
        },
        commitSegment: async (req) => ({ ok: true, turnId: `t_${req.segmentIndex}`, ordinal: req.segmentIndex }),
    });

    // 开篇失败 → failed，不自动重发
    const f1 = await runner.start('camp-event', 'ev_patrol', {
        playerText: '夜巡查哨',
        turnPrompts: [{ position: 'system', content: '夜巡引导' }],
    });
    assert.equal(f1.ok, false);
    assert.equal(f1.phase, SEGMENT_PHASES.FAILED);
    assert.match(f1.error.message, /502/);
    assert.equal(f1.record.retrySnapshot.segmentIndex, 1);
    assert.equal(f1.record.retrySnapshot.playerText, '夜巡查哨');

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(callCount, 1, '失败后绝不得自动重发');

    // 显式 retry → 重发同一段（segmentIndex 仍为 1）
    const r1 = await runner.retry('ev_patrol');
    assert.equal(r1.ok, true);
    assert.equal(r1.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(callCount, 2);
    assert.equal(calls[1].segmentIndex, 1);
    assert.equal(calls[1].playerText, '夜巡查哨');
    assert.deepEqual(calls[1].turnPrompts, [{ position: 'system', content: '夜巡引导' }]);

    await runner.openSegment('ev_patrol');

    // 第 2 段返回 ok:false → failed，不自动重发
    const f2 = await runner.submitCustomAction('ev_patrol', '我顺着围墙外侧追查脚印', {
        turnPrompts: [{ position: 'depth', depth: 0, content: '段2提示' }],
    });
    assert.equal(f2.ok, false);
    assert.equal(f2.phase, SEGMENT_PHASES.FAILED);
    assert.equal(f2.error.code, 'timeout');
    assert.equal(f2.record.segmentIndex, 2);
    assert.equal(callCount, 3);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(callCount, 3, '第2段失败后绝不得自动重发');

    // 显式 retry → 重发第 2 段并结案
    const r2 = await runner.retry('ev_patrol');
    assert.equal(r2.ok, true);
    assert.equal(r2.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(r2.isConclusionSegment, true);
    assert.equal(callCount, 4);
    assert.equal(calls[3].segmentIndex, 2);
    assert.equal(calls[3].playerText, '我顺着围墙外侧追查脚印');
});

test('immersive-segment-runner: commit failure in openSegment preserves generated body without regenerating LLM', async () => {
    const storage = createMemStorage();
    let submitCount = 0;
    let commitCount = 0;

    const runner = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-commit',
        branchId: 'main',
        submitSegment: async () => {
            submitCount += 1;
            return {
                ok: true,
                body: '已生成正文。[surv:event-choices|测试|测试|settle::结束::直接结束::已完成。::士气+1]',
            };
        },
        commitSegment: async () => {
            commitCount += 1;
            if (commitCount === 1) throw new Error('commit lock busy');
            return { ok: true, turnId: 't_ok', ordinal: 5 };
        },
    });

    await runner.start('camp-event', 'ev_c1', { playerText: '开始' });
    const badOpen = await runner.openSegment('ev_c1');
    assert.equal(badOpen.ok, false);
    assert.equal(badOpen.reason, 'commit-failed');
    assert.equal(badOpen.phase, SEGMENT_PHASES.SEGMENT_READY, 'commit 失败应保留 segment-ready 以便重试接入');
    assert.equal(submitCount, 1);

    const okOpen = await runner.openSegment('ev_c1');
    assert.equal(okOpen.ok, true);
    assert.equal(okOpen.phase, SEGMENT_PHASES.VIEWING);
    assert.equal(okOpen.turnId, 't_ok');
    assert.equal(submitCount, 1, '重试接入不得重复调用 submitSegment');
});

test('immersive-segment-runner: sessionId|branchId isolation with migrated legacy storage', async () => {
    const storage = createMemStorage({
        // 缺正文的旧记录迁移为显式恢复状态，不影响 scope 隔离
        'igs_surv_immersive_event_runner_v1:sessA|main': JSON.stringify({
            v: 2,
            event: { eventId: 'legacy_ev', phase: 'opening-ready' },
            readyByEventId: {},
        }),
    });

    let activeScope = { sessionId: 'sessA', branchId: 'main' };
    const runner = createImmersiveSegmentRunner({
        storage,
        getScope: () => activeScope,
        submitSegment: async ({ id }) => ({
            ok: true,
            body: `正文_${id}。[surv:event-choices|标题|短标|settle::收尾::收尾::结束。::士气+1]`,
        }),
        commitSegment: async () => ({ ok: true, turnId: 't1', ordinal: 1 }),
    });

    // 旧键迁移后可诊断恢复
    assert.equal(runner.getState('legacy_ev').phase, SEGMENT_PHASES.FAILED);
    assert.equal(runner.listActive().length, 1);
    runner.clearRecord('legacy_ev');
    assert.equal(runner.getStorageKey(), `${SEGMENT_RUNNER_STORAGE_PREFIX}sessA|main`);

    // 在 sessA|main 启动事件
    await runner.start('camp-event', 'ev_a', { playerText: '会话A事件' });
    assert.ok(storage.getItem(`${SEGMENT_RUNNER_STORAGE_PREFIX}sessA|main`));
    assert.equal(runner.isProtagonistLocked(), true);

    // 切换到 sessB|branch-2：完全隔离，不串数据、不串锁
    activeScope = { sessionId: 'sessB', branchId: 'branch-2' };
    assert.equal(runner.getStorageKey(), `${SEGMENT_RUNNER_STORAGE_PREFIX}sessB|branch-2`);
    assert.equal(runner.getState('ev_a'), null);
    assert.equal(runner.listActive().length, 0);
    assert.equal(runner.isProtagonistLocked(), false);

    // 在 sessB|branch-2 启动探险
    await runner.start('expedition', 'exp_b', { playerText: '会话B探险' });
    assert.ok(storage.getItem(`${SEGMENT_RUNNER_STORAGE_PREFIX}sessB|branch-2`));
    assert.equal(runner.getState('exp_b')?.kind, 'expedition');
    assert.equal(runner.getState('ev_a'), null);

    // 切回 sessA|main：原记录完好且不含 exp_b
    activeScope = { sessionId: 'sessA', branchId: 'main' };
    assert.equal(runner.getState('ev_a')?.kind, 'camp-event');
    assert.equal(runner.getState('exp_b'), null);
    assert.equal(runner.isProtagonistLocked(), true);
});

test('immersive-segment-runner: reload recovery (segment-ready opens directly; generating & processing without body become failed without auto-resubmit)', async () => {
    const storage = createMemStorage();
    const scopeKey = 'sess-reload|main';
    const storageKey = `${SEGMENT_RUNNER_STORAGE_PREFIX}${scopeKey}`;

    // 场景 1：segment-ready 落盘后重载，新实例可直接 openSegment 接入
    const runner1 = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-reload',
        branchId: 'main',
        submitSegment: async () => ({
            ok: true,
            body: '准备就绪的第1段。[surv:event-choices|夜半敲门|夜半敲门|advance::开门探查::握紧武器开门]',
            sessionId: 'sess-reload',
            branchId: 'main',
        }),
        commitSegment: async () => ({ ok: true, turnId: 't_reloaded', ordinal: 7 }),
    });
    await runner1.start('camp-event', 'ev_ready', { playerText: '听见敲门声' });
    assert.equal(runner1.getState('ev_ready').phase, SEGMENT_PHASES.SEGMENT_READY);

    let commitCalls = 0;
    let submitCallsAfterReload = 0;
    const runnerAfterReload1 = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-reload',
        branchId: 'main',
        submitSegment: async () => {
            submitCallsAfterReload += 1;
            return { ok: true, body: 'should not run' };
        },
        commitSegment: async (req) => {
            commitCalls += 1;
            assert.equal(req.expectedSessionId, 'sess-reload');
            assert.equal(req.expectedBranchId, 'main');
            return { ok: true, turnId: 't_reloaded', ordinal: 7 };
        },
    });

    const loadRes1 = runnerAfterReload1.load();
    assert.equal(loadRes1.ok, true);
    assert.equal(runnerAfterReload1.getState('ev_ready').phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(runnerAfterReload1.isProtagonistLocked(), true);

    const openRes = await runnerAfterReload1.openSegment('ev_ready');
    assert.equal(openRes.ok, true);
    assert.equal(openRes.phase, SEGMENT_PHASES.VIEWING);
    assert.equal(commitCalls, 1);
    assert.equal(submitCallsAfterReload, 0);

    // 场景 2：模拟刷新时存在 processing（段2无正文）与 generating（段1无正文）
    const persisted = JSON.parse(storage.getItem(storageKey));
    persisted.records.ev_ready.phase = SEGMENT_PHASES.PROCESSING;
    persisted.records.ev_ready.segmentIndex = 2;
    persisted.records.ev_ready.retrySnapshot = {
        stage: 'custom',
        segmentIndex: 2,
        playerText: '我绕到侧窗偷看门外',
        input: '我绕到侧窗偷看门外',
        turnPrompts: [{ position: 'depth', depth: 0, content: '侧窗提示' }],
        markerId: 'seg_camp-event_ev_ready_2',
        action: { kind: 'custom', text: '我绕到侧窗偷看门外' },
        retryCount: 0,
    };
    persisted.records.exp_interrupted = {
        kind: 'expedition',
        id: 'exp_interrupted',
        title: '废弃水厂',
        badgeLabel: '废弃水厂',
        phase: SEGMENT_PHASES.GENERATING,
        engaged: true,
        segmentIndex: 1,
        segments: [],
        choices: [],
        pendingAction: null,
        isConclusionSegment: false,
        pendingResolution: null,
        resolution: null,
        forceResolveRequired: false,
        forceResolved: false,
        forceResolveDiagnostic: null,
        diagnostics: [],
        lastError: null,
        retrySnapshot: {
            stage: 'opening',
            segmentIndex: 1,
            playerText: '带队前往废弃水厂',
            input: '带队前往废弃水厂',
            turnPrompts: [],
            markerId: 'seg_expedition_exp_interrupted_1',
            action: null,
            retryCount: 0,
        },
        meta: {},
        createdAt: 1000,
        updatedAt: 1000,
    };
    storage.setItem(storageKey, JSON.stringify(persisted));

    let retrySubmits = 0;
    const runnerAfterReload2 = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-reload',
        branchId: 'main',
        submitSegment: async (req) => {
            retrySubmits += 1;
            return {
                ok: true,
                body: `重试成功_${req.id}_seg${req.segmentIndex}。[surv:event-resolve|${req.id}|恢复结案]`,
            };
        },
        commitSegment: async () => ({ ok: true, turnId: 't_after', ordinal: 8 }),
    });

    const loadRes2 = runnerAfterReload2.load();
    assert.equal(loadRes2.ok, true);
    assert.deepEqual(new Set(loadRes2.recoveredIds), new Set(['ev_ready', 'exp_interrupted']));

    const recProc = runnerAfterReload2.getState('ev_ready');
    assert.equal(recProc.phase, SEGMENT_PHASES.FAILED);
    assert.equal(recProc.lastError.code, 'background-generation-interrupted');
    assert.equal(recProc.lastError.message, '后台生成已中断');
    assert.equal(recProc.lastError.previousPhase, SEGMENT_PHASES.PROCESSING);

    const recGen = runnerAfterReload2.getState('exp_interrupted');
    assert.equal(recGen.phase, SEGMENT_PHASES.FAILED);
    assert.equal(recGen.lastError.code, 'background-generation-interrupted');
    assert.equal(recGen.lastError.message, '后台生成已中断');
    assert.equal(recGen.lastError.previousPhase, SEGMENT_PHASES.GENERATING);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(retrySubmits, 0, '重载恢复后绝不得自动重发');

    // 显式 retry() 可从断点快照恢复生成第 2 段
    const retried = await runnerAfterReload2.retry('ev_ready');
    assert.equal(retried.ok, true);
    assert.equal(retried.phase, SEGMENT_PHASES.SEGMENT_READY);
    assert.equal(retried.record.segmentIndex, 2);
    assert.equal(retrySubmits, 1);
});

test('immersive-segment-runner: corrupt JSON in storage surfaces structured diagnostic error and never silently overwrites', async () => {
    const key = `${SEGMENT_RUNNER_STORAGE_PREFIX}sess-bad|main`;
    const corruptRaw = '{not-valid-json';
    const storage = createMemStorage({ [key]: corruptRaw });

    const runner = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-bad',
        branchId: 'main',
        submitSegment: async () => ({ ok: true, body: 'should not execute' }),
    });

    const loaded = runner.load();
    assert.equal(loaded.ok, false);
    assert.equal(loaded.error.code, 'storage-corrupt');
    assert.equal(loaded.error.storageKey, key);
    assert.equal(loaded.error.rawPreview, corruptRaw);

    const diag = runner.getLoadError();
    assert.ok(diag);
    assert.equal(diag.code, 'storage-corrupt');

    // 尝试写入被拒收，且原始损坏内容绝不被静默覆盖
    const startRes = await runner.start('camp-event', 'ev_1', { playerText: '测试' });
    assert.equal(startRes.ok, false);
    assert.equal(startRes.reason, 'storage-corrupt');
    assert.equal(storage.getItem(key), corruptRaw, '损坏数据不得在读取或失败写入时被静默覆盖');

    // 非法数据结构（合法 JSON 但非 v=1 records 形态）同样报 storage-corrupt
    const badShapeKey = `${SEGMENT_RUNNER_STORAGE_PREFIX}sess-shape|main`;
    storage.setItem(badShapeKey, JSON.stringify({ v: 99, records: [] }));
    const shapeLoad = runner.setScope({ sessionId: 'sess-shape', branchId: 'main' });
    assert.equal(shapeLoad.ok, false);
    assert.equal(shapeLoad.error.code, 'storage-corrupt');
    assert.equal(shapeLoad.error.cause, 'invalid-envelope-shape');

    // 显式 clearCorruptStorage() 后可恢复正常写入
    const cleared = runner.clearCorruptStorage();
    assert.equal(cleared.ok, true);
    assert.equal(runner.getLoadError(), null);
    const afterClear = await runner.start('camp-event', 'ev_clean', { playerText: '恢复后启动' });
    assert.equal(afterClear.ok, true);
});

test('parseSegmentOutcome: prioritizes conclusion tag over choices with diagnostic and checks wrong kind tag', () => {
    const both = '结案正文。[surv:event-choices|标题|短标|advance::误输出::多余选项][surv:event-resolve|ev_1|正常结案]';
    const out1 = parseSegmentOutcome(both, { kind: 'camp-event', id: 'ev_1' });
    assert.equal(out1.concluded, true);
    assert.equal(out1.choices.length, 0);
    assert.ok(out1.diagnostics.some((d) => d.code === 'resolution-with-choices'));

    const wrongKind = '营地事件误写了探险返营标签。[surv:exp-return|exp_1|返营]';
    const out2 = parseSegmentOutcome(wrongKind, { kind: 'camp-event', id: 'ev_1' });
    assert.equal(out2.concluded, false);
    assert.ok(out2.diagnostics.some((d) => d.code === 'unexpected-conclusion-tag-kind'));
});

test('immersive-segment-runner: clearRecord / abort({ discard: true }) during processing and generating discards late results without re-locking protagonist', async () => {
    const createDeferred = () => {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => {
            resolve = res;
            reject = rej;
        });
        return { promise, resolve, reject };
    };

    const storage = createMemStorage();
    const events = [];
    let buildDeferred = null;
    const submitDeferreds = [];

    const runner = createImmersiveSegmentRunner({
        storage,
        sessionId: 'sess-abandon-race',
        branchId: 'main',
        buildTurnRequest: async ({ segmentIndex }) => {
            if (segmentIndex === 2 && buildDeferred) {
                return buildDeferred.promise;
            }
            return { playerText: `段${segmentIndex}`, turnPrompts: [] };
        },
        submitSegment: async (req) => {
            if (req.segmentIndex === 1) {
                return {
                    ok: true,
                    body: '开篇。[surv:event-choices|东门异响|东门异响|advance::追查::追查::我追查出去|settle::收尾::收尾::收尾。::士气+1]',
                };
            }
            const d = createDeferred();
            submitDeferreds.push({ req, d });
            return d.promise;
        },
        commitSegment: async (req) => ({ ok: true, turnId: `t_${req.segmentIndex}`, ordinal: req.segmentIndex }),
    });

    runner.subscribe((ev) => events.push(`${ev.event}:${ev.record?.phase || 'none'}:lock=${ev.protagonistLocked}`));

    // Case A: 在 processing（buildTurnRequest 挂起）期间放弃 -> 不应再触发 submitSegment，晚到 buildTurnRequest 被丢弃
    buildDeferred = createDeferred();
    await runner.start('camp-event', 'ev_proc', { pregenerate: true });
    await runner.openSegment('ev_proc');
    assert.equal(runner.isProtagonistLocked(), true);

    const advProcPromise = runner.chooseOption('ev_proc', 'choice_1');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(runner.getState('ev_proc')?.phase, SEGMENT_PHASES.PROCESSING);

    const clearProcRes = runner.clearRecord('ev_proc');
    assert.equal(clearProcRes.ok, true);
    assert.equal(runner.getState('ev_proc'), null);
    assert.equal(runner.isProtagonistLocked(), false);

    buildDeferred.resolve({ playerText: '晚到的构词结果', turnPrompts: [] });
    const advProcRes = await advProcPromise;
    assert.equal(advProcRes.ok, false);
    assert.equal(advProcRes.abandoned, true);
    assert.equal(advProcRes.discarded, true);
    assert.equal(submitDeferreds.length, 0, 'processing 中被放弃后绝不可继续派发 submitSegment');
    assert.equal(runner.getState('ev_proc'), null);
    assert.equal(runner.isProtagonistLocked(), false);

    // Case B: 在 generating（submitSegment 在途）期间先 abort({ discard: true }) 再 clearRecord -> 晚到成功正文被丢弃
    buildDeferred = null;
    await runner.start('camp-event', 'ev_gen', { pregenerate: true });
    await runner.openSegment('ev_gen');
    const advGenPromise = runner.chooseOption('ev_gen', 'choice_1');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(submitDeferreds.length, 1);
    assert.equal(runner.getState('ev_gen')?.phase, SEGMENT_PHASES.GENERATING);

    const eventsBeforeAbandon = events.length;
    const abortRes = runner.abort('ev_gen', { discard: true });
    assert.equal(abortRes.ok, true);
    assert.equal(abortRes.abortedInFlight, true);
    assert.equal(submitDeferreds[0].req.signal.aborted, true, 'abort must signal in-flight AbortController');
    const clearGenRes = runner.clearRecord('ev_gen');
    assert.equal(clearGenRes.ok, true);
    assert.equal(runner.isProtagonistLocked(), false);

    // 宿主忽略 AbortSignal 晚到返回有效正文
    submitDeferreds[0].d.resolve({
        ok: true,
        body: '迟到的第2段正文。[surv:event-choices|东门异响|东门异响|settle::收尾::收尾::完毕。::士气+1]',
    });
    const advGenRes = await advGenPromise;
    assert.equal(advGenRes.ok, false);
    assert.equal(advGenRes.abandoned, true);
    assert.equal(advGenRes.discarded, true);
    assert.equal(runner.getState('ev_gen'), null, '晚到结果不得写回 records');
    assert.equal(runner.isProtagonistLocked(), false, '晚到结果不得重新锁住主角');
    const persistedAfter = JSON.parse(storage.getItem(runner.getStorageKey()));
    assert.equal(persistedAfter.records.ev_gen, undefined, '晚到结果不得写回持久化存储');
    const eventsAfterAbandon = events.slice(eventsBeforeAbandon);
    assert.equal(eventsAfterAbandon.some((e) => e.startsWith('segment-ready:') || e.startsWith('failed:')), false, '晚到结果不得触发 segment-ready 或 failed 通知');
});

test('immersive-segment-runner: clearing expedition propagates storage failure and retains lock until persisted removal', async (t) => {
    const storage = createMemStorage();
    const runner = createImmersiveSegmentRunner({ storage, sessionId: 'p7-clear',
        submitSegment: async () => ({ ok: true, body: '尚在探索。' }) });
    await runner.start('expedition', 'exp_clear');
    const before = runner.getState('exp_clear');
    const write = t.mock.method(storage, 'setItem', () => { throw new Error('p7-clear-quota'); });
    const failed = runner.clearRecord('exp_clear');
    assert.equal(failed.ok, false);
    assert.match(failed.error.message, /p7-clear-quota/);
    assert.deepEqual(runner.getState('exp_clear'), before);
    assert.equal(runner.isProtagonistLocked(), true);
    write.mock.restore();
    assert.equal(runner.clearRecord('exp_clear').ok, true);
    const reloaded = createImmersiveSegmentRunner({ storage, sessionId: 'p7-clear' });
    assert.equal(reloaded.isProtagonistLocked(), false);
    assert.equal(reloaded.getState('exp_clear'), null);
});


for (const failedPhase of ['processing', 'generating']) test(`F3: ${failedPhase} report snapshot write failure stops generation and exposes explicit retry`, async (t) => {
    const storage = createMemStorage();
    let submits = 0;
    const runner = createImmersiveSegmentRunner({
        storage, sessionId: 'report-storage', branchId: 'main',
        submitSegment: async () => { submits += 1; return { ok: true, body: '探索现场。' }; },
        commitSegment: async () => ({ ok: true, turnId: 't1', ordinal: 1 }),
    });
    await runner.start('expedition', 'exp-report', { playerText: '出发' });
    await runner.openSegment('exp-report');
    const setItem = storage.setItem;
    let failWrite = true;
    let retrying = false;
    t.mock.method(storage, 'setItem', (key, value) => {
        if (failWrite && (retrying || JSON.parse(value).records['exp-report']?.phase === failedPhase)) throw new Error('report-snapshot-full');
        return setItem(key, value);
    });
    const text = 'combat-report\n{"reportId":"report-storage"}';
    const result = await runner.submitCustomAction('exp-report', text);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'storage-write-error');
    assert.match(result.error.message, /report-snapshot-full/);
    assert.equal(runner.getState('exp-report').phase, 'failed');
    assert.equal(runner.getState('exp-report').retrySnapshot.playerText, text);
    assert.equal(runner.isProtagonistLocked(), true);
    assert.equal(submits, 1, 'failed snapshot must not dispatch the next model request');
    const snapshot = runner.getState('exp-report').retrySnapshot;
    retrying = true;
    const blockedRetry = await runner.retry('exp-report');
    assert.equal(blockedRetry.reason, 'storage-write-error');
    assert.equal(blockedRetry.phase, 'failed');
    assert.match(blockedRetry.error.message, /report-snapshot-full/);
    assert.equal(blockedRetry.record.retrySnapshot.playerText, snapshot.playerText);
    assert.equal(blockedRetry.record.retrySnapshot.segmentIndex, snapshot.segmentIndex);
    assert.equal(submits, 1, 'persistent storage failure must also block explicit retry');
    failWrite = false;
    assert.equal((await runner.retry('exp-report')).ok, true);
    assert.equal(submits, 2);
});

for (const kind of ['expedition', 'camp-event']) test(`FX10: ${kind} opening snapshot write failure blocks model until explicit retry persists`, async (t) => {
    const storage = createMemStorage();
    let submits = 0;
    const runner = createImmersiveSegmentRunner({ storage, sessionId: 'opening-storage',
        submitSegment: async ({ playerText }) => {
            submits += 1;
            assert.equal(playerText, '首段请求');
            return { ok: true, body: '现场展开。' };
        },
    });
    const write = t.mock.method(storage, 'setItem', () => { throw new Error('opening-snapshot-full'); });
    const failed = await runner.start(kind, 'opening', { playerText: '首段请求' });
    assert.equal(failed.reason, 'storage-write-error');
    assert.equal(failed.phase, 'failed');
    assert.match(failed.error.message, /opening-snapshot-full/);
    assert.equal(runner.getState('opening').retrySnapshot.stage, 'opening');
    assert.equal(runner.getState('opening').retrySnapshot.segmentIndex, 1);
    assert.equal(submits, 0);
    assert.equal((await runner.retry('opening')).reason, 'storage-write-error');
    assert.equal(runner.getState('opening').phase, 'failed');
    assert.equal(submits, 0);
    write.mock.restore();
    assert.equal((await runner.retry('opening')).ok, true);
    assert.equal(runner.getState('opening').phase, 'segment-ready');
    assert.equal(submits, 1);
});

test('M4b：从目录接入 segment-ready 时，收束先提交当前段再生成一次', async () => {
    const requests = [];
    const runner = createImmersiveSegmentRunner({
        storage: createMemStorage(),
        submitSegment: async ({ action }) => {
            requests.push(action?.kind || 'opening');
            return { ok: true, body: action ? '门已关好。[surv:event-resolve|gate|安全]' : '大门敞开。' };
        },
        commitSegment: async () => ({ ok: true, turnId: 't1', ordinal: 1 }),
    });
    const ready = await runner.start('camp-event', 'gate');
    assert.equal(ready.phase, SEGMENT_PHASES.SEGMENT_READY);
    const result = await runner.requestConclusion('gate');
    assert.equal(result.ok, true);
    assert.equal(result.record.segments[0].committed, true);
    assert.equal(result.isConclusionSegment, true);
    assert.deepEqual(requests, ['opening', 'conclude']);
});

test('M4b：收束双击互斥；失败不重发，显式重试保留行动；提交失败不能确认', async () => {
    const actions = [];
    const runner = createImmersiveSegmentRunner({
        storage: createMemStorage(),
        submitSegment: async ({ action }) => {
            if (!action) return { ok: true, body: '大门紧闭。' };
            actions.push(action);
            if (actions.length === 1) return { ok: false, code: 'timeout' };
            return { ok: true, body: '大门已经锁好。[surv:event-resolve|gate|安全][surv:event-choices|大门|门|advance::追查::查验]' };
        },
        commitSegment: async ({ segmentIndex }) => segmentIndex === 1
            ? { ok: true, turnId: 't1', ordinal: 1 } : { ok: false, code: 'commit-failed' },
    });
    await runner.start('camp-event', 'gate');
    await runner.openSegment('gate');
    const [failed, duplicate] = await Promise.all([runner.requestConclusion('gate'), runner.requestConclusion('gate')]);
    assert.equal(failed.phase, 'failed');
    assert.equal(duplicate.ok, false);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].kind, 'conclude');
    assert.equal(runner.isProtagonistLocked(), true);
    const retried = await runner.retry('gate');
    assert.deepEqual(actions, [actions[0], actions[0]]);
    assert.equal(retried.isConclusionSegment, true);
    assert.deepEqual(retried.choices, []);
    assert.doesNotMatch(retried.segment.body, /event-choices/);
    assert.equal((await runner.openSegment('gate')).ok, false);
    assert.equal(runner.confirmResolution('gate').ok, false);
    assert.equal(runner.isProtagonistLocked(), true);
    assert.equal(actions.length, 2);
});

for (const [kind, tag] of [['camp-event', 'event-resolve'], ['expedition', 'exp-return']]) {
    test(`M4b：${kind} 收束目标错误，禁止重放错误标签、自动续写及解锁`, async () => {
        const committed = [];
        let calls = 0;
        const runner = createImmersiveSegmentRunner({
            storage: createMemStorage(),
            submitSegment: async ({ action }) => {
                calls++;
                return { ok: true, body: action
                    ? `雨停了。[surv:${tag}|wrong|错误目标][surv:event-check|cha|困难|说服两名探子|二人动摇倒戈|恼羞成怒拔刀]`
                    : '雨还在下。' };
            },
            commitSegment: async ({ body }) => ({ ok: true, ordinal: committed.push(body), turnId: `t${committed.length}` }),
        });
        await runner.start(kind, 'here');
        await runner.openSegment('here');
        assert.equal((await runner.requestConclusion('here')).phase, kind === 'camp-event' ? SEGMENT_PHASES.SEGMENT_READY : SEGMENT_PHASES.FORCE_RESOLVE_PENDING);
        const opened = await runner.openSegment('here');
        assert.equal(opened.outcomeFlight, undefined);
        assert.deepEqual(committed, ['雨还在下。', '雨停了。']);
        assert.equal(runner.confirmResolution('here').ok, false);
        assert.equal(runner.isProtagonistLocked(), true);
        assert.equal(calls, 2);
    });
}


test('结案文案：提交后单次请求、在途共享、跨事件固定 system、重载不重发、账本仍只取正文', async () => {
    const storage = createMemStorage();
    const calls = [];
    const copy = { narrative: '村民都回去了。', impacts: ['警戒解除', '士气+999'] };
    const opts = { storage, getScopeKey: () => 'ac|main',
        submitSegment: async ({ id, segmentIndex }) => ({ ok: true, body: segmentIndex === 1 ? '门外有人。'
            : `门外安静了。[surv:morale|+1|安全][surv:event-resolve|${id}|归家]` }),
        commitSegment: async ({ segmentIndex }) => ({ ok: true, ordinal: segmentIndex }),
        requestOutcomeCopy: prompt => new Promise(resolve => calls.push({ prompt, resolve })) };
    const runner = createImmersiveSegmentRunner(opts);
    for (const id of ['east', 'west']) {
        await runner.start('camp-event', id, { title: id });
        await runner.openSegment(id);
        await runner.submitCustomAction(id, '上前');
        const before = calls.length;
        await runner.openSegment(id);
        assert.equal(calls.length, before + 1);
        const ready = runner.prepareOutcomeCopy(id);
        assert.equal(ready, runner.prepareOutcomeCopy(id));
        const { prompt, resolve } = calls.at(-1);
        assert.equal(prompt.system, calls[0].prompt.system);
        assert.deepEqual(JSON.parse(prompt.user), { title: id, summaries: ['门外有人。', '门外安静了。'], ending: '门外安静了。',
            settlement: [{ kind: 'morale', text: '营地士气 +1' }] });
        resolve(JSON.stringify(copy));
        assert.deepEqual(await ready, copy);
        const restored = createImmersiveSegmentRunner(opts);
        const { pendingResolution, segments } = restored.getState(id);
        assert.deepEqual(pendingResolution.copy, copy);
        assert.equal(pendingResolution.settlementTags[0].parts[0], '+1');
        assert.doesNotMatch(segments.at(-1).body, /999/);
        assert.deepEqual(await restored.prepareOutcomeCopy(id), copy);
        assert.equal(runner.confirmResolution(id).ok, true);
    }
    assert.equal(calls.length, 2);
});

test('结案文案：JSON 和字段校验失败只重试一次，持久化标签摘要及单条诊断', async () => {
    for (const result of ['{', { narrative: '字'.repeat(281), impacts: ['甲', '乙'] },
        { narrative: '文', impacts: ['甲'] }, { narrative: '文', impacts: ['甲', '乙'], morale: 4 },
        { narrative: '文', impacts: ['甲', '乙', '丙', '丁', '戊'] }, { narrative: '文', impacts: [1, 2] }]) {
        let calls = 0;
        const opts = { storage: createMemStorage(), submitSegment: async () => ({ ok: true, body: '终章。[surv:event-resolve|gate|平安]' }),
            commitSegment: async () => ({ ok: true, ordinal: 1 }), requestOutcomeCopy: async () => {
                calls++;
                return typeof result === 'string' ? result : JSON.stringify(result);
            } };
        const runner = createImmersiveSegmentRunner(opts);
        await runner.start('camp-event', 'gate');
        assert.equal(calls, 0);
        await runner.openSegment('gate');
        assert.deepEqual(await runner.prepareOutcomeCopy('gate'), { narrative: '平安', impacts: [] });
        assert.equal(calls, 2);
        assert.equal(createImmersiveSegmentRunner(opts).getState('gate').diagnostics.filter(d => d.code === 'outcome-copy-failed').length, 1);
        assert.equal(runner.confirmResolution('gate').ok, true);
    }
    const wrong = createImmersiveSegmentRunner({ storage: createMemStorage(),
        submitSegment: async () => ({ ok: true, body: '误报。[surv:event-resolve|elsewhere|平安]' }),
        commitSegment: async () => ({ ok: true, ordinal: 1 }), requestOutcomeCopy: () => assert.fail('错误目标不能预生成') });
    await wrong.start('camp-event', 'gate');
    await wrong.openSegment('gate');
    assert.equal(wrong.prepareOutcomeCopy('gate'), null);
    assert.equal(wrong.getState('gate').diagnostics[0].code, 'resolution-target-mismatch');
});
