import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ATOM_MAP,
    GENERATIVE_ATOMS,
    VALID_VISUAL_PROPS,
    VALID_VISUAL_SHELLS,
    computeAtomScore,
    normalizeResourceId,
    sanitizeAtomEntry,
} from '../src/survival/generative-atoms.js';
import {
    ERA_SCORE_CAPS,
    VALID_BLUEPRINT_KINDS,
    applyCustomBlueprintRegisterOp,
    applyCustomBlueprintRemoveOp,
    blueprintToBuildingDef,
    compileCustomBlueprint,
    createInitialCustomRegistryState,
    evaluateCustomBuildingDailyEffects,
    getBlueprintSlotLimit,
    importCustomLibraryPayload,
    listCustomBlueprints,
    serializeCustomLibraryExport,
} from '../src/survival/blueprint-compiler.js';
import {
    BLUEPRINT_DIRECTOR_LEASE_KEY,
    buildDeterministicFallbackDraft,
    detectStoryProposalHints,
    extractBlueprintJson,
    requestBlueprintDraft,
} from '../src/survival/blueprint-director.js';

test('1. generative-atoms.js：30 个正交原子五大类完备、15 外壳 / 28 挂件白名单、v1 资源别名与边界钳位', () => {
    assert.equal(GENERATIVE_ATOMS.length, 30, '必须精确定义 30 个正交机制原子');
    assert.equal(Object.keys(ATOM_MAP).length, 30);
    assert.equal(VALID_VISUAL_SHELLS.length, 15, '必须精确定义 15 种合法视觉外壳');
    assert.equal(VALID_VISUAL_PROPS.length, 28, '必须精确定义 28 种合法视觉挂件');

    const byCategory = GENERATIVE_ATOMS.reduce((acc, atom) => {
        acc[atom.category] = (acc[atom.category] || 0) + 1;
        return acc;
    }, {});
    assert.deepEqual(byCategory, {
        economy: 5,
        grid_env: 6,
        social: 7,
        defense: 6,
        constraint: 6,
    });

    // 每个原子均具备必要字段与 describe(val) 纯函数
    for (const atom of GENERATIVE_ATOMS) {
        assert.ok(atom.id && atom.label && atom.resourceScope);
        assert.ok(atom.polarity === 'benefit' || atom.polarity === 'drawback');
        assert.equal(typeof atom.describe, 'function');
        assert.ok(atom.describe(atom.defaultValue).length > 0);
    }

    // v1/v2 资源别名归一化
    assert.equal(normalizeResourceId('food'), 'food_raw');
    assert.equal(normalizeResourceId('medicine'), 'medkit');
    assert.equal(normalizeResourceId('meds'), 'medkit');
    assert.equal(normalizeResourceId('钢材'), 'alloy');

    // 非法原子静默剔除，超界值硬钳位
    const bad = sanitizeAtomEntry({ id: 'god_mode_infinite', amount: 9999 });
    assert.equal(bad.atom, null);
    assert.ok(bad.warnings.some((w) => w.startsWith('unknown_atom:')));

    const clamped = sanitizeAtomEntry({ id: 'produce_daily', resource: 'food', amount: 999, cheatFlag: true });
    assert.deepEqual(clamped.atom, { id: 'produce_daily', resource: 'food_raw', amount: 12 });
    assert.equal(clamped.clamped, true);

    // 负值 noise_delta 按降噪收益计分，正值按噪音制约计分
    assert.equal(computeAtomScore({ id: 'noise_delta', amount: -8 }).polarity, 'benefit');
    assert.equal(computeAtomScore({ id: 'noise_delta', amount: 8 }).polarity, 'drawback');
});

test('2. 废土 KTV 完整编译链路：副 API 容错解析 → 点数天平核价 → toBuildingDef() 适配 → 通电/断电日结评估', async () => {
    let capturedOptions = null;
    const mockSecondaryLlm = {
        async request(req, options) {
            capturedOptions = options;
            return {
                ok: true,
                text: `<thought>把旧铁皮棚改成废土KTV，加霓虹灯管和大喇叭，附带耗电与噪音制约。</thought>
\`\`\`json
{
  "kind": "custom_building",
  "name": "废土铁皮KTV",
  "description": "由旧集装箱改造的营地歌厅，极大缓解绝望情绪并拉近同伴距离。",
  "cost": { "wood": 1 },
  "atoms": [
    { "id": "morale_daily", "amount": 3 },
    { "id": "need_satisfy", "need": "recreation", "amount": 4 },
    { "id": "bond_rate", "amount": 15 },
    { "id": "power_draw", "amount": 4 },
    { "id": "noise_delta", "amount": 8 },
    { "id": "unpowered_penalty", "amount": 100 }
  ],
  "visualSpec": {
    "shell": "iron_container",
    "props": ["neon_tubes", "rooftop_megaphone", "music_speaker", "string_lights", "illegal_prop"],
    "tint": "#d98a5b",
    "glowColor": "#ff6b9d"
  }
}
\`\`\``,
            };
        },
    };

    const res = await requestBlueprintDraft({
        proposalText: '把旧铁皮棚改成废土KTV，让大家晚上能唱两嗓子解压',
        era: 1,
        proposerName: '罗川',
        campSummary: '第8天，5人，电网余量 8kW',
        secondaryLlm: mockSecondaryLlm,
    });

    assert.equal(res.ok, true);
    assert.equal(res.source, 'llm');
    assert.equal(capturedOptions.leaseKey, BLUEPRINT_DIRECTOR_LEASE_KEY);

    const bp = res.blueprint;
    assert.equal(bp.kind, 'custom_building');
    assert.equal(bp.name, '废土铁皮KTV');
    assert.equal(bp.lockedByResearch, false, '带有合理耗电/噪音制约的 Era 1 KTV 不应被超帽锁定');
    assert.ok(bp.buildCost.wood >= 6 && bp.buildCost.scrap >= 5, '必须忽略 AI 伪造的 wood:1 并由天平公平核价');
    assert.ok(res.warnings.some((w) => w.startsWith('ignored_draft_cost:')));
    assert.equal(bp.visualSpec.shell, 'iron_container');
    assert.equal(bp.visualSpec.props.length, 4, '挂件应剔除非法项并严格封顶 4 个');
    assert.ok(!bp.visualSpec.props.includes('illegal_prop'));

    // toBuildingDef() 适配器兼容 camp-engine.js，且纯 JSON 序列化不含方法字段
    const buildingDef = bp.toBuildingDef();
    assert.equal(buildingDef.id, bp.id);
    assert.equal(buildingDef.isCustom, true);
    assert.equal(buildingDef.levels[0].effects.morale, 3);
    assert.ok(buildingDef.levels[0].cost.wood >= 6);
    const jsonClone = JSON.parse(JSON.stringify(bp));
    assert.equal(typeof jsonClone.toBuildingDef, 'undefined');
    assert.deepEqual(blueprintToBuildingDef(jsonClone).levels, buildingDef.levels);

    // 日结评估：通电时提供士气/娱乐/羁绊与正噪音威胁；断电时受 unpowered_penalty(100%) 停摆
    const poweredEval = evaluateCustomBuildingDailyEffects(bp, { powered: true, workersEff: 1.0 });
    assert.equal(poweredEval.morale, 3);
    assert.equal(poweredEval.needsSatisfied.recreation, 4);
    assert.equal(poweredEval.bondRate, 15);
    assert.equal(poweredEval.powerKw, -4);
    assert.equal(poweredEval.noise, 8);
    assert.ok(poweredEval.threatDelta > 0, '高噪音 KTV 应产生正向威胁增量');

    const unpoweredEval = evaluateCustomBuildingDailyEffects(bp, { powered: false, workersEff: 1.0 });
    assert.equal(unpoweredEval.morale, 0, '断电停摆后士气收益归零');
    assert.equal(unpoweredEval.noise, 0, '断电停机后不再产生噪音');
});

test('3. 蛋托棉被隔音插件编译与插槽叠加：实装到 KTV 后精准抵消噪音与噪音威胁', () => {
    const ktvDraft = buildDeterministicFallbackDraft('把旧铁皮棚改成废土KTV', { era: 1, proposerName: '罗川' });
    const ktv = compileCustomBlueprint(ktvDraft, { era: 1 }).blueprint;

    const modDraft = buildDeterministicFallbackDraft('用蛋托和旧棉被做个隔音插件，贴在KTV墙上', {
        kind: 'custom_mod',
        era: 1,
        proposerName: '苏晴',
    });
    const modCompiled = compileCustomBlueprint(modDraft, { era: 1 });
    assert.equal(modCompiled.ok, true);
    const mod = modCompiled.blueprint;
    assert.equal(mod.kind, 'custom_mod');
    assert.ok(mod.atoms.some((a) => a.id === 'noise_delta' && a.amount < 0), '隔音插件应含负向 noise_delta');
    assert.ok(mod.visualSpec.props.includes('soundproof_pads'), '应挂载 soundproof_pads 挂件');
    assert.equal(mod.workSlots, 0, '插件不占人工岗槽位');

    const beforeMod = evaluateCustomBuildingDailyEffects(ktv, { powered: true, workersEff: 1 });
    const afterMod = evaluateCustomBuildingDailyEffects(ktv, { powered: true, workersEff: 1, installedMods: [mod] });
    assert.equal(beforeMod.noise, 8);
    assert.ok(afterMod.noise <= 0, `安装蛋托隔音插件后噪音应被压至 <=0，实际 ${afterMod.noise}`);
    assert.equal(afterMod.threatDelta, 0, '噪音消除后噪音威胁应归零');
    assert.ok(afterMod.insulation >= 12, '棉被内衬同时提供保温增益');
});

test('4. 防作弊铁律：恶意“0成本999粮”无制约神建筑被钳位、强制加制约、自动核价并触发 Era 1 超帽锁定', () => {
    const cheatDraft = {
        kind: 'custom_building',
        name: '无限造粮神殿',
        description: '零成本每天白嫖999份口粮',
        cost: { wood: 0, scrap: 0 },
        buildCost: { wood: 0 },
        maintenanceCost: {},
        workSlots: 0,
        atoms: [
            { id: 'produce_daily', resource: 'food', amount: 999 },
            { id: 'fake_infinite_god_atom', amount: 99999 },
        ],
        visualSpec: { shell: 'nonexistent_palace', props: ['bad_prop'] },
    };

    const res = compileCustomBlueprint(cheatDraft, { era: 1 });
    assert.equal(res.ok, true);
    const { blueprint: bp, balanceReport, warnings } = res;

    // 1) 非法原子剔除 + 999 被硬钳位为 12
    const prodAtom = bp.atoms.find((a) => a.id === 'produce_daily');
    assert.ok(prodAtom);
    assert.equal(prodAtom.resource, 'food_raw');
    assert.equal(prodAtom.amount, 12, '999 产出必须被硬钳位到最大值 12');
    assert.equal(balanceReport.clampedAtomCount, 1);

    // 2) 彻底忽略伪造 0 成本，由天平确定性算出公平高造价
    assert.ok(bp.buildCost.wood >= 15, `木料核价应合理高于 15，实际 ${bp.buildCost.wood}`);
    assert.ok(bp.buildCost.scrap >= 12, `废铁核价应合理高于 12，实际 ${bp.buildCost.scrap}`);
    assert.ok(bp.workSlots >= 1, '高产设施必须要求成员值守');
    assert.ok(balanceReport.ignoredDraftCostFields.includes('cost'));
    assert.ok(balanceReport.ignoredDraftCostFields.includes('buildCost'));

    // 3) 强制现实代价自动补齐（benefitScore = 36 >= 20 且原草案 0 制约）
    assert.ok(balanceReport.autoAddedDrawbacks.length >= 1, '必须自动补齐至少 1 条现实制约');
    assert.ok(balanceReport.drawbackCredit > 0);

    // 4) Era 1 超帽（netScore > 25）自动锁定待科研
    assert.ok(balanceReport.netScore > ERA_SCORE_CAPS[1], `净分 ${balanceReport.netScore} 应超出 Era 1 上限 25`);
    assert.equal(bp.lockedByResearch, true, '超帽蓝图应自动标记 lockedByResearch = true');
    assert.ok(bp.requiredResearchPoints >= 25);
    assert.ok(balanceReport.capReason.length > 0);

    // 5) 非法视觉字段安全回退，绝不为空
    assert.ok(VALID_VISUAL_SHELLS.includes(bp.visualSpec.shell));
    assert.ok(bp.visualSpec.props.length >= 1);
    assert.ok(warnings.some((w) => w.startsWith('unknown_atom:fake_infinite_god_atom')));
});

test('5. 纪元强度帽（Era 1=25 / Era 2=45 / Era 3=70 / Era 4=100）与 lock / clamp 双策略', () => {
    assert.deepEqual(ERA_SCORE_CAPS, { 1: 25, 2: 45, 3: 70, 4: 100 });

    const heavyDraft = {
        kind: 'custom_building',
        name: '重型激光棱镜堡垒',
        atoms: [
            { id: 'camp_defense', amount: 24 },
            { id: 'turret_salvo', amount: 5 },
            { id: 'power_draw', amount: 6 },
        ],
    };

    const era1Lock = compileCustomBlueprint(heavyDraft, { era: 1, capStrategy: 'lock' });
    assert.equal(era1Lock.blueprint.lockedByResearch, true, 'Era 1 应超帽锁定');
    assert.ok(era1Lock.blueprint.requiredEra >= 2);

    const era1Clamp = compileCustomBlueprint(heavyDraft, { era: 1, capStrategy: 'clamp' });
    assert.equal(era1Clamp.blueprint.lockedByResearch, false, 'clamp 策略降档后不应再锁定');
    assert.equal(era1Clamp.balanceReport.clampedToEraCap, true);
    assert.ok(era1Clamp.balanceReport.netScore <= ERA_SCORE_CAPS[1], 'clamp 后净分必须 <= Era 1 上限 25');

    const era3Lock = compileCustomBlueprint(heavyDraft, { era: 3, capStrategy: 'lock' });
    assert.equal(era3Lock.blueprint.lockedByResearch, false, '同一蓝图在 Era 3（上限 70）下直接解锁');
});

test('6. 四类自定义对象全覆盖编译，非法类型不能降级为建筑', () => {
    const drafts = [
        {
            kind: 'custom_building',
            name: '废土温泉澡堂',
            atoms: [
                { id: 'stamina_rec', amount: 6 },
                { id: 'heat_aura', amount: 6 },
                { id: 'upkeep_daily', resource: 'water', amount: 2 },
            ],
            visualSpec: { shell: 'brick_house', props: ['steam_vent', 'water_tank'] },
        },
        {
            kind: 'custom_mod',
            name: '活性炭滤芯模组',
            atoms: [
                { id: 'pollution_delta', amount: -6 },
                { id: 'upkeep_reduce', amount: 12 },
            ],
        },
        {
            kind: 'custom_recipe',
            name: '马铃薯乙醇蒸馏法',
            atoms: [
                { id: 'recipe_convert', inputResource: 'food_raw', inputAmount: 3, outputResource: 'fuel', outputAmount: 2 },
            ],
        },

        {
            kind: 'custom_tactical_card',
            name: '自制铝热燃烧瓶',
            atoms: [
                { id: 'battle_card_inject', copies: 2, cardName: '铝热燃烧瓶', effectText: '造成持续灼烧并破甲' },
                { id: 'combat_stat_buff', stat: 'atk', amount: 2 },
            ],
        },
    ];

    const seenKinds = new Set();
    const existingIds = [];
    for (const draft of drafts) {
        const res = compileCustomBlueprint(draft, { era: 2, existingIds });
        assert.equal(res.ok, true, `${draft.kind} 编译应成功`);
        const bp = res.blueprint;
        seenKinds.add(bp.kind);
        existingIds.push(bp.id);

        assert.ok(VALID_VISUAL_SHELLS.includes(bp.visualSpec.shell));
        assert.ok(bp.visualSpec.props.length >= 1 && bp.visualSpec.props.length <= 4);

        if (bp.kind === 'custom_mod') assert.equal(bp.modSpec.installSlot, 'mod');
        if (bp.kind === 'custom_recipe') {
            assert.equal(bp.recipeSpec.inputs.food_raw, 3);
            assert.equal(bp.recipeSpec.outputs.fuel, 2);
        }

        if (bp.kind === 'custom_tactical_card') {
            assert.equal(bp.cardSpec.name, '铝热燃烧瓶');
            assert.equal(bp.cardSpec.copies, 2);
        }
    }

    assert.deepEqual(VALID_BLUEPRINT_KINDS, ['custom_building', 'custom_mod', 'custom_recipe', 'custom_tactical_card']);
    assert.equal(seenKinds.size, 4);
    assert.deepEqual(seenKinds, new Set(VALID_BLUEPRINT_KINDS));
    for (const kind of ['custom_tech', 'tech', 'invalid', '']) {
        const result = compileCustomBlueprint({ kind, name: '废土模块焊装理论', atoms: [{ id: 'craft_speed_bonus', amount: 18 }] });
        assert.equal(result.ok, false);
        assert.equal(result.error, 'invalid_kind');
        assert.equal(result.blueprint, null);
    }
});

test('7. Registry 状态机：纪元名额上限（3/8/15/99）、注册/移除与 Turn Journal 确定性重放', () => {
    assert.equal(getBlueprintSlotLimit({ era: 1 }), 3);
    assert.equal(getBlueprintSlotLimit({ era: 2 }), 8);
    assert.equal(getBlueprintSlotLimit({ era: 3 }), 15);
    assert.equal(getBlueprintSlotLimit({ era: 4 }), 99);
    assert.equal(getBlueprintSlotLimit({ era: 1, camp: { designStudioLevel: 2 } }), 8);

    const ops = [
        { type: 'custom-blueprint-register', draft: buildDeterministicFallbackDraft('废土KTV', { era: 1 }) },
        { type: 'custom-blueprint-register', draft: buildDeterministicFallbackDraft('蛋托隔音插件', { kind: 'custom_mod', era: 1 }) },
        { type: 'custom-blueprint-register', draft: buildDeterministicFallbackDraft('锅炉澡堂', { era: 1 }) },
        { type: 'custom-blueprint-register', draft: buildDeterministicFallbackDraft('第4个超出Era1名额的温室', { era: 1 }) },
    ];

    const replay = () => {
        const state = { era: 1, customRegistry: createInitialCustomRegistryState() };
        const results = ops.map((op) => applyCustomBlueprintRegisterOp(state, op));
        return { state, results };
    };

    const runA = replay();
    const runB = replay();

    // Era 1 上限为 3，第 4 个应被 slot_limit_reached 拦截
    assert.equal(runA.results[0].ok, true);
    assert.equal(runA.results[1].ok, true);
    assert.equal(runA.results[2].ok, true);
    assert.equal(runA.results[3].ok, false);
    assert.equal(runA.results[3].reason, 'slot_limit_reached');

    // 按类型过滤与移除
    assert.equal(listCustomBlueprints(runA.state, 'custom_mod').length, 1);
    assert.equal(listCustomBlueprints(runA.state, 'custom_building').length, 2);

    // 两次独立重放字节级完全确定性一致
    assert.deepEqual(
        JSON.parse(JSON.stringify(runA.state.customRegistry)),
        JSON.parse(JSON.stringify(runB.state.customRegistry)),
    );

    // 移除一条后再注册第 4 个应成功
    const removeId = runA.results[2].blueprint.id;
    const rem = applyCustomBlueprintRemoveOp(runA.state, { blueprintId: removeId });
    assert.equal(rem.ok, true);
    assert.equal(listCustomBlueprints(runA.state).length, 2);

    const retry4 = applyCustomBlueprintRegisterOp(runA.state, ops[3]);
    assert.equal(retry4.ok, true);
    assert.equal(listCustomBlueprints(runA.state).length, 3);
});

test('8. 跨局个人废土图鉴库导入导出：合法往返保留且篡改导出的作弊 JSON 导入时被自动重核', () => {
    const bp1 = compileCustomBlueprint(buildDeterministicFallbackDraft('废土KTV', { era: 1 }), { era: 1 }).blueprint;
    const bp2 = compileCustomBlueprint(buildDeterministicFallbackDraft('蛋托隔音插件', { kind: 'custom_mod', era: 1 }), { era: 1 }).blueprint;

    const exportedJson = serializeCustomLibraryExport([bp1, bp2]);
    const imported = importCustomLibraryPayload(exportedJson, { era: 2 });
    assert.equal(imported.ok, true);
    assert.equal(imported.blueprints.length, 2);
    assert.equal(imported.rejected.length, 0);
    assert.equal(imported.blueprints[0].id, bp1.id);

    // 模拟玩家手工篡改导出文件：注入 0 成本与 999 生粮
    const tamperedObj = JSON.parse(exportedJson);
    tamperedObj.blueprints[0].buildCost = { wood: 0, scrap: 0 };
    tamperedObj.blueprints[0].atoms = [{ id: 'produce_daily', resource: 'food', amount: 999 }];

    const reimported = importCustomLibraryPayload(JSON.stringify(tamperedObj), { era: 1 });
    assert.equal(reimported.ok, true);
    const recompiled = reimported.blueprints[0];
    assert.equal(recompiled.atoms.find((a) => a.id === 'produce_daily').amount, 12, '导入篡改图鉴仍必须重过钳位');
    assert.ok(recompiled.buildCost.wood >= 15, '导入篡改图鉴仍必须重算公平造价');
    assert.equal(recompiled.lockedByResearch, true);
});

test('9. 离线/异常确定性降级编译器与 directiveHint 微调', async () => {
    // 副 API 抛错时自动降级至确定性语义编译器
    const brokenLlm = {
        async request() {
            throw new Error('network_timeout');
        },
    };
    const res = await requestBlueprintDraft({
        proposalText: '把旧铁皮棚改成废土KTV',
        era: 1,
        proposerName: '老陶',
        secondaryLlm: brokenLlm,
    });
    assert.equal(res.ok, true);
    assert.equal(res.source, 'fallback');
    assert.equal(res.fallbackReason, 'network_timeout');
    assert.equal(res.blueprint.name, '废土铁皮KTV');
    assert.ok(res.blueprint.atoms.some((a) => a.id === 'morale_daily'));

    // 按“更省电/低噪”方向重拟应降低功耗与噪音
    const ecoRes = await requestBlueprintDraft({
        proposalText: '把旧铁皮棚改成废土KTV',
        era: 1,
        directiveHint: '更省电、低噪一点',
        secondaryLlm: { async request() { return { ok: false, error: 'offline' }; } },
    });
    assert.equal(ecoRes.ok, true);
    const stdPower = res.blueprint.atoms.find((a) => a.id === 'power_draw')?.amount ?? 0;
    const ecoPower = ecoRes.blueprint.atoms.find((a) => a.id === 'power_draw')?.amount ?? 0;
    const stdNoise = res.blueprint.atoms.find((a) => a.id === 'noise_delta')?.amount ?? 0;
    const ecoNoise = ecoRes.blueprint.atoms.find((a) => a.id === 'noise_delta')?.amount ?? 0;
    assert.ok(ecoPower < stdPower, `省电重拟应降低功耗（${ecoPower} < ${stdPower}）`);
    assert.ok(ecoNoise < stdNoise, `低噪重拟应降低噪音（${ecoNoise} < ${stdNoise}）`);

    // JSON 容错提取测试
    assert.deepEqual(extractBlueprintJson('杂文 {"kind":"custom_mod","name":"测试",} 尾部'), {
        kind: 'custom_mod',
        name: '测试',
    });
});

test('10. 0ms 剧情创意捕捉（detectStoryProposalHints）：精准识别建造/改造/插件提案，日常闲聊不误触发', () => {
    const ktvHint = detectStoryProposalHints(
        '夜里大家围着火塘发呆，罗川敲着空铁皮集装箱打趣。',
        '要不咱们把那个旧铁皮棚改造成废土KTV吧，挂几根霓虹灯管！',
    );
    assert.equal(ktvHint.detected, true);
    assert.equal(ktvHint.suggestedKind, 'custom_building');
    assert.ok(ktvHint.confidence >= 0.7);
    assert.ok(ktvHint.suggestedTitle.includes('KTV'));

    const modHint = detectStoryProposalHints(
        '苏晴提议用废蛋托和旧棉被研制隔音插件贴在铁皮墙内侧。',
        '好主意，按她说的办。',
    );
    assert.equal(modHint.detected, true);
    assert.equal(modHint.suggestedKind, 'custom_mod');

    const chitchatHint = detectStoryProposalHints(
        '黄昏的风卷起几片枯叶，火塘里的柴火噼啪作响。',
        '嗯，我点点头去门口吹会儿风。',
    );
    assert.equal(chitchatHint.detected, false, '纯日常闲聊绝不应误触发创意提案气泡');
    for (const text of ['搞个', '弄个', '做个', '修个', '配个', '建个']) {
        assert.equal(detectStoryProposalHints('', `${text}温室`).detected, false);
    }
    assert.equal(detectStoryProposalHints('在工坊发现一张设计图，准备继续探索。', '先改造旧车。回到工坊').detected, false);
    assert.equal(detectStoryProposalHints('', `新建${'荒地'.repeat(20)}水塔`).detected, false);
    for (const text of ['立项', '画蓝图', '出图纸', '改装设计', '自创配方', '自创战术卡', '建造一座地下温室']) {
        assert.equal(detectStoryProposalHints('', text).detected, true, text);
    }
});
