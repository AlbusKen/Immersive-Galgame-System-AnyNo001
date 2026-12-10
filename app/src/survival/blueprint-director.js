// 生存版 2.0 副 API「总工程师编译器」与剧情创意捕捉器：
// - 通过 ./secondary-llm-survival.js 独立 leaseKey 发起副请求，绝不写入物理楼层、绝不污染主线正文；
// - 提供 0ms 纯函数剧情创意捕捉（detectStoryProposalHints），无需消耗 Token 即可亮起立项提案气泡；
// - 副 API 返回一律经容错 JSON 提取 + blueprint-compiler.js 点数天平强校验；
// - 副 API 离线/超时/未配置时自动切换至确定性语义编译器（buildDeterministicFallbackDraft），确保 100% 可用与可测。

import { createSecondaryLlm } from './secondary-llm-survival.js';
import {
    GENERATIVE_ATOMS,
    VALID_VISUAL_PROPS,
    VALID_VISUAL_SHELLS,
} from './generative-atoms.js';
import {
    VALID_BLUEPRINT_KIND_SET,
    compileCustomBlueprint,
} from './blueprint-compiler.js';

export const BLUEPRINT_DIRECTOR_LEASE_KEY = 'survival_blueprint_director';

const PROPOSAL_ACTION_RE =
    /(?:想|打算|不如|可以|准备|试着|干脆|咱们|我们|我要|能不能)?(?:建个|建一座|建一个|造个|造一座|造一个|搭个|搭一座|搭一个|改造成|改装成|改装|改造|开个|开一家|做个|做一个|发明|设计|研制|研发|焊个|焊一个|拼个|拼一个|弄个|弄一个|搞个|搞一个|修个|修一个|配个|立项|画张蓝图|出个图纸)/;

const PROPOSAL_DOMAIN_HINT_RE =
    /(?:KTV|ktv|歌厅|酒馆|酒吧|澡堂|浴室|温室|蘑菇|菌房|炮台|机枪|哨塔|隔音|消音|插件|配件|模组|配方|酿酒|蒸馏|发电|太阳能|风力|沼气|医疗|诊所|工坊|车库|图书馆|茶馆|广播|电台|战术卡|燃烧瓶|诱饵|陷阱|科技|工艺|铁皮棚|集装箱|地窖|水塔|蒸馏器|热泵|取暖)/i;

function cleanText(text, maxLen = 220) {
    return String(text ?? '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function inferKindFromText(text, explicitKind = '') {
    const rawKind = String(explicitKind || '').trim().toLowerCase();
    if (rawKind && rawKind !== 'auto' && VALID_BLUEPRINT_KIND_SET.has(rawKind)) {
        return rawKind;
    }
    const s = String(text || '');
    if (/插件|隔音|消音|挂件|模组|内衬|滤芯|改装件|加装/.test(s)) return 'custom_mod';
    if (/战术卡|卡牌|燃烧瓶|烟雾弹|震撼弹|陷阱卡|手雷|诱饵弹|军火牌/.test(s)) return 'custom_tactical_card';
    if (/配方|酿造|酿酒|蒸馏|烹制|合成|提炼|制糖|制盐|加工法/.test(s) && !/建|盖|搭|改造成|房|厅|棚|塔|室|屋|站/.test(s)) {
        return 'custom_recipe';
    }
    if (/科技|理论|工艺|技术路线|逆向工程|科研项目|研究方向/.test(s)) return 'custom_tech';
    return 'custom_building';
}

function extractCompactTitle(text, fallback = '废土自研设施') {
    const s = cleanText(text, 80);
    if (!s) return fallback;
    const quoted = s.match(/[「“"《]([^」”"》]{2,18})[」”"》]/);
    if (quoted && quoted[1]) return quoted[1].trim();
    const afterVerb = s.match(/(?:改造成|改装成|建个|建一座|建一个|造个|造一座|造一个|搭个|搭一个|开个|开一家|做个|做一个|发明|设计|研制|研发|弄个|搞个)([^，。！？,.!?；;\n]{2,16})/);
    if (afterVerb && afterVerb[1]) {
        return afterVerb[1].replace(/^(?:一个|一座|一套|那种|这个|那个)/, '').trim().slice(0, 18) || fallback;
    }
    return s.slice(0, 14) || fallback;
}

// 0ms 纯函数剧情创意捕捉（不消耗任何 LLM Token）：
// 监测玩家输入与本轮 VN 叙事中的建造/改造/发明意向，亮起轻量立项提示气泡。
export function detectStoryProposalHints(narrativeText = '', userInput = '') {
    const cleanInput = cleanText(userInput, 260);
    const cleanNar = cleanText(narrativeText, 600);

    const checkText = (str, baseBoost) => {
        if (!str) return null;
        const actionMatch = str.match(PROPOSAL_ACTION_RE);
        const domainMatch = str.match(PROPOSAL_DOMAIN_HINT_RE);
        if (!actionMatch && !domainMatch) return null;

        let confidence = 0;
        if (actionMatch) confidence += 0.45 + baseBoost;
        if (domainMatch) confidence += 0.35 + baseBoost * 0.5;
        if (actionMatch && domainMatch) confidence += 0.15;
        if (confidence < 0.55) return null;

        // 提取包含触发词的短句片段
        const anchorIdx = actionMatch ? actionMatch.index : domainMatch.index;
        const start = Math.max(0, anchorIdx - 12);
        const snippet = str.slice(start, Math.min(str.length, anchorIdx + 56)).trim();
        return {
            confidence: Number(Math.min(0.98, confidence).toFixed(2)),
            matchedTrigger: `${actionMatch ? actionMatch[0] : ''}${actionMatch && domainMatch ? '+' : ''}${domainMatch ? domainMatch[0] : ''}`,
            proposalSnippet: snippet,
            suggestedKind: inferKindFromText(snippet),
            suggestedTitle: extractCompactTitle(snippet, domainMatch ? `废土${domainMatch[0]}` : '自研提案'),
        };
    };

    const fromInput = checkText(cleanInput, 0.12);
    const fromNar = checkText(cleanNar, 0.0);
    const best = (fromInput && (!fromNar || fromInput.confidence >= fromNar.confidence)) ? fromInput : fromNar;

    if (!best) {
        return {
            detected: false,
            confidence: 0,
            suggestedKind: 'custom_building',
            suggestedTitle: '',
            matchedTrigger: '',
            proposalSnippet: '',
        };
    }

    return {
        detected: true,
        ...best,
    };
}

// 容错提取副 API 返回中的 JSON 对象（自动剥离 <thought>、Markdown 代码块、尾随逗号）
export function extractBlueprintJson(rawText) {
    let text = String(rawText ?? '').trim();
    if (!text) return null;
    text = text.replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
        text = fence[1].trim();
    }
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace < 0 || lastBrace <= firstBrace) return null;
    const candidate = text.slice(firstBrace, lastBrace + 1);
    try {
        return JSON.parse(candidate);
    } catch {
        try {
            return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
        } catch {
            return null;
        }
    }
}

// 构造紧凑强约束的总工程师副 API 提示词
export function buildBlueprintDirectorPrompts({
    proposalText = '',
    kind = 'auto',
    era = 1,
    campSummary = '',
    proposerName = '营地工程组',
    directiveHint = '',
} = {}) {
    const resolvedKind = inferKindFromText(proposalText, kind);
    const atomIds = GENERATIVE_ATOMS.map((a) => `${a.id}(${a.polarity === 'benefit' ? '+' : '-'}:${a.min}..${a.max})`).join(', ');
    const systemPrompt = [
        '你是末日废土避难所的「总工程师蓝图编译器」，负责把玩家的自然语言创意编译为严格合法的机制原子 JSON 草案。',
        '必须只输出单个 JSON 对象，严禁输出任何解释性文字、Markdown 围栏或多余字段。',
        '重要平衡规则：造价与工期由底层引擎点数天平自动核定，禁止在 JSON 中填写 cost/buildCost；凡高收益设施必须附带贴合现实的功耗、维护或噪音制约。',
        `合法 kind：custom_building | custom_mod | custom_recipe | custom_tech | custom_tactical_card（本次推荐：${resolvedKind}）。`,
        `合法原子 ID 白名单（30个）：${atomIds}`,
        `合法 visualSpec.shell（15种）：${VALID_VISUAL_SHELLS.join(', ')}`,
        `合法 visualSpec.props（28种，最多选4个）：${VALID_VISUAL_PROPS.join(', ')}`,
        '合法资源 ID：food_raw, water, wood, scrap, fuel, ration, alloy, component, chemical, medkit, core_cell, scrip。',
        '输出 JSON 结构：{"kind":"...","name":"不超过16字","description":"不超过80字","proposerName":"...","atoms":[{"id":"...","amount":...}],"visualSpec":{"shell":"...","props":["..."],"tint":"#RRGGBB","glowColor":"#RRGGBB"}}',
    ].join('\n');

    const userPrompt = [
        `【当前纪元】Era ${era}`,
        `【提案人】${cleanText(proposerName, 24) || '营地工程组'}`,
        `【创意提案】${cleanText(proposalText, 240) || '新建实用营地设施'}`,
        directiveHint ? `【调整方向】${cleanText(directiveHint, 120)}` : '',
        campSummary ? `【营地现状摘要】${cleanText(campSummary, 300)}` : '',
        '请编译为 2~5 个严格贴合主题且真实制约合理的机制原子 JSON。',
    ].filter(Boolean).join('\n');

    return { systemPrompt, userPrompt, resolvedKind };
}

// 离线 / 副 API 不可用时的确定性语义蓝图编译器（覆盖常见废土创意并支持 directiveHint 微调）
export function buildDeterministicFallbackDraft(
    proposalText = '',
    { kind = 'auto', era = 1, proposerName = '营地工程组', directiveHint = '' } = {},
) {
    const text = cleanText(proposalText, 240);
    const hint = cleanText(directiveHint, 120);
    const resolvedKind = inferKindFromText(text, kind);
    const lowPowerHint = /省电|低耗|节能|无电/.test(hint);
    const lowNoiseHint = /低噪|静音|安静|降噪|消音/.test(hint);

    let name = extractCompactTitle(text, '废土自研设施');
    let description = `由${cleanText(proposerName, 20) || '工程组'}根据「${text.slice(0, 32) || name}」构想绘制的废土实用工程蓝图。`;
    let atoms = [];
    let visualSpec = { shell: 'iron_container', props: ['warm_doorlight'], tint: '#c89b6e', glowColor: '#f5a623' };
    let extra = {};

    if (resolvedKind === 'custom_mod' || /隔音|消音|蛋托|棉被|静音/.test(text)) {
        name = /蛋托|棉被|隔音/.test(text) ? '蛋托棉被隔音插件' : extractCompactTitle(text, '废土改装插件');
        if (/隔音|消音|蛋托|棉被|静音/.test(text)) {
            description = '利用废纸蛋托与旧棉被拼接的吸音内衬模块，显著削减娱乐或工业设施的外泄噪音并附带保温效果。';
            atoms = [
                { id: 'noise_delta', amount: -8 },
                { id: 'insulation', amount: 12 },
                { id: 'upkeep_daily', resource: 'wood', amount: 1 },
            ];
            visualSpec = { shell: 'iron_container', props: ['soundproof_pads'], tint: '#b59c7c', glowColor: 'none' };
            extra = { targetCategories: ['facility', 'production'] };
        } else if (/太阳能|光伏|节电|省电/.test(text)) {
            description = '加装于屋顶的拼装光伏节能模组，降低设施能耗并小幅回补电网。';
            atoms = [
                { id: 'power_gen', amount: 4 },
                { id: 'upkeep_reduce', amount: 10 },
                { id: 'upkeep_daily', resource: 'scrap', amount: 1 },
            ];
            visualSpec = { shell: 'iron_container', props: ['solar_panels'], tint: '#7d93a8', glowColor: '#7ec8a0' };
            extra = { targetCategories: ['any'] };
        } else {
            description = '针对现有营地设施的通用改装插件，强化隔热耐用度并提升维护效率。';
            atoms = [
                { id: 'upkeep_reduce', amount: 15 },
                { id: 'insulation', amount: 10 },
                { id: 'upkeep_daily', resource: 'scrap', amount: 1 },
            ];
            visualSpec = { shell: 'iron_container', props: ['mech_arm', 'soundproof_pads'], tint: '#9ea6ad', glowColor: '#d8b46c' };
            extra = { targetCategories: ['any'] };
        }
    } else if (/KTV|ktv|歌厅|唱K|卡拉OK|点歌|音响|酒吧|酒馆|夜店|俱乐部/i.test(text)) {
        name = /酒馆|酒吧/.test(text) ? '铁皮棚废土酒馆' : '废土铁皮KTV';
        description = '由废旧铁皮集装箱改装的营地夜宵歌厅，挂满修复霓虹灯管与二手功放，极大提振士气与羁绊，但耗电且易招引外围注意。';
        atoms = [
            { id: 'morale_daily', amount: lowPowerHint ? 2 : 3 },
            { id: 'need_satisfy', need: 'recreation', amount: lowNoiseHint ? 3 : 4 },
            { id: 'bond_rate', amount: 15 },
            { id: 'power_draw', amount: lowPowerHint ? 2 : 4 },
            { id: 'noise_delta', amount: lowNoiseHint ? 4 : 8 },
            { id: 'unpowered_penalty', amount: 100 },
        ];
        visualSpec = {
            shell: 'iron_container',
            props: ['neon_tubes', 'music_speaker', 'rooftop_megaphone', 'string_lights'],
            tint: '#d98a5b',
            glowColor: '#ff6b9d',
        };
    } else if (/澡堂|浴室|温泉|桑拿|热水澡/.test(text)) {
        name = '锅炉蒸汽公共澡堂';
        description = '以废铁锅炉加热净水打造的营地热浴房，温暖驱寒、迅速缓解成员体力与精力疲惫。';
        atoms = [
            { id: 'stamina_rec', amount: 7 },
            { id: 'energy_rec', amount: 6 },
            { id: 'heat_aura', amount: 6 },
            { id: 'need_satisfy', need: 'comfort', amount: 4 },
            { id: 'upkeep_daily', resource: 'water', amount: 2 },
            { id: 'upkeep_daily', resource: 'fuel', amount: 1 },
        ];
        visualSpec = {
            shell: 'brick_house',
            props: ['steam_vent', 'water_tank', 'stove_flue', 'warm_doorlight'],
            tint: '#c99372',
            glowColor: '#f5a623',
        };
    } else if (/温室|蘑菇|菌房|水培|种菜|菜棚|种植/.test(text)) {
        name = /蘑菇|菌/.test(text) ? '暗室菌菇培育房' : '玻璃拱棚恒温温室';
        description = '利用旧世玻璃与保温棚膜搭建的受控种植舱，抵御酸雨寒潮并稳定补充营地口粮。';
        atoms = [
            { id: 'produce_daily', resource: 'food_raw', amount: 5 },
            { id: 'insulation', amount: 16 },
            { id: 'upkeep_daily', resource: 'water', amount: 2 },
            { id: 'power_draw', amount: lowPowerHint ? 1 : 2 },
        ];
        visualSpec = {
            shell: 'glass_greenhouse',
            props: ['vines_planter', 'water_tank', 'drying_rack'],
            tint: '#8fb589',
            glowColor: '#7ec8a0',
        };
    } else if (/酿酒|蒸馏|酒精|乙醇|罐头|加工|烘干|配方/.test(text) || resolvedKind === 'custom_recipe') {
        const isEthanol = /酒精|乙醇|蒸馏|燃料/.test(text);
        name = isEthanol ? '生物乙醇蒸馏工艺' : '废土果酒与热餐加工法';
        description = isEthanol
            ? '将多余生粮发酵蒸馏为高纯度生物乙醇燃料，缓解营地发电与载具燃料瓶颈。'
            : '利用密封铁罐与土灶将生粮转化为耐储存的加工热餐并兼顾士气安抚。';
        atoms = [
            {
                id: 'recipe_convert',
                inputResource: 'food_raw',
                inputAmount: 3,
                outputResource: isEthanol ? 'fuel' : 'ration',
                outputAmount: 2,
            },
            ...(isEthanol ? [] : [{ id: 'morale_daily', amount: 2 }]),
            { id: 'noise_delta', amount: lowNoiseHint ? 2 : 4 },
        ];
        visualSpec = {
            shell: 'kiln_furnace',
            props: ['barrel_sign', 'chimney_pipe', 'fuel_drums'],
            tint: '#b8835a',
            glowColor: '#e89b48',
        };
        extra = { stationCategory: 'workshop' };
    } else if (/炮台|机枪|哨塔|防御|碉堡|火力|电网/.test(text)) {
        name = '自动哨戒火力炮台';
        description = '以沙袋掩体、探照灯与废铁重构的营地外围火力点，大幅提升防线并在保卫战提供每回合齐射支援。';
        atoms = [
            { id: 'camp_defense', amount: 12 },
            { id: 'turret_salvo', amount: 2 },
            { id: 'power_draw', amount: lowPowerHint ? 3 : 5 },
            { id: 'noise_delta', amount: lowNoiseHint ? 4 : 7 },
            { id: 'unpowered_penalty', amount: 100 },
        ];
        visualSpec = {
            shell: 'fort_bastion',
            props: ['sandbag_turret', 'spotlight_rig', 'barbed_wire', 'ammo_crates'],
            tint: '#7c858c',
            glowColor: '#e06c53',
        };
    } else if (/发电|太阳能|风力|沼气|反应堆|电池/.test(text)) {
        const isSolar = /太阳能|光伏/.test(text);
        name = isSolar ? '拼装光伏发电阵列' : '废土沼气柴油发电机';
        description = isSolar
            ? '回收旧世碎裂光伏板拼接的静音发电阵列，零燃料稳定供能。'
            : '以废弃卡车引擎改装的营地发电机组，高功率输出但伴随轰鸣噪音与燃料消耗。';
        atoms = isSolar
            ? [
                { id: 'power_gen', amount: 7 },
                { id: 'upkeep_daily', resource: 'scrap', amount: 1 },
            ]
            : [
                { id: 'power_gen', amount: 11 },
                { id: 'upkeep_daily', resource: 'fuel', amount: 2 },
                { id: 'noise_delta', amount: lowNoiseHint ? 5 : 9 },
                { id: 'pollution_delta', amount: 5 },
            ];
        visualSpec = {
            shell: 'kiln_furnace',
            props: isSolar ? ['solar_panels', 'generator_box'] : ['generator_box', 'chimney_pipe', 'fuel_drums'],
            tint: '#8e99a3',
            glowColor: '#f5c242',
        };
    } else if (resolvedKind === 'custom_tactical_card' || /战术卡|燃烧瓶|诱饵|烟雾|陷阱|狙击/.test(text)) {
        name = extractCompactTitle(text, '废土自制战术牌');
        description = `由营地兵工组现场研发的专属战术卡牌，可直接编入 IGS 战斗卡组提供关键压制。`;
        atoms = [
            { id: 'battle_card_inject', copies: 2, cardName: name, effectText: '对敌阵投掷自制战术装置并掩护队友' },
            { id: 'combat_stat_buff', stat: 'atk', amount: 2 },
            { id: 'upkeep_daily', resource: 'scrap', amount: 1 },
        ];
        visualSpec = {
            shell: 'bunker_hatch',
            props: ['ammo_crates', 'barbed_wire'],
            tint: '#8a7368',
            glowColor: '#e06c53',
        };
    } else if (resolvedKind === 'custom_tech') {
        name = extractCompactTitle(text, '废土衍生工艺');
        description = '由营地工程组基于残骸逆向与实战经验总结出的衍生科技节点，全面优化日常运作效率。';
        atoms = [
            { id: 'craft_speed_bonus', amount: 16 },
            { id: 'upkeep_reduce', amount: 12 },
            { id: 'intel_clue_rate', amount: 10 },
        ];
        visualSpec = {
            shell: 'radio_mast',
            props: ['radar_dish', 'antenna_array'],
            tint: '#7f98ab',
            glowColor: '#69c4ff',
        };
        extra = { parentTechId: 'core_engineering' };
    } else {
        // 通用自然语言兜底
        atoms = [
            { id: 'morale_daily', amount: 2 },
            { id: 'storage_cap', amount: 20 },
            { id: 'upkeep_daily', resource: 'scrap', amount: 1 },
        ];
        visualSpec = {
            shell: 'wood_shack',
            props: ['warm_doorlight', 'cloth_awning'],
            tint: '#c89b6e',
            glowColor: '#f5a623',
        };
    }

    return {
        kind: resolvedKind,
        name,
        description,
        proposerName: cleanText(proposerName, 24) || '营地工程组',
        originReason: text,
        atoms,
        visualSpec,
        ...extra,
        _eraHint: era,
    };
}

// 发起副 API 蓝图编译请求（离线/异常自动降级至确定性语义编译器，所有输出必经点数天平强校验）
export async function requestBlueprintDraft({
    proposalText = '',
    kind = 'auto',
    era = 1,
    campSummary = '',
    proposerName = '营地工程组',
    secondaryLlm = null,
    directiveHint = '',
    existingIds = [],
    capStrategy = 'lock',
    globalObject = globalThis,
} = {}) {
    const cleanProposal = cleanText(proposalText, 240);
    const { systemPrompt, userPrompt, resolvedKind } = buildBlueprintDirectorPrompts({
        proposalText: cleanProposal,
        kind,
        era,
        campSummary,
        proposerName,
        directiveHint,
    });

    const fallbackCompile = (fallbackReason) => {
        const fallbackDraft = buildDeterministicFallbackDraft(cleanProposal, {
            kind: resolvedKind,
            era,
            proposerName,
            directiveHint,
        });
        const compiled = compileCustomBlueprint(fallbackDraft, {
            era,
            existingIds,
            capStrategy,
        });
        return {
            ok: compiled.ok,
            source: 'fallback',
            fallbackReason,
            blueprint: compiled.blueprint,
            balanceReport: compiled.balanceReport,
            warnings: compiled.warnings,
            rawDraft: fallbackDraft,
        };
    };

    let llm = secondaryLlm;
    if (!llm) {
        try {
            llm = createSecondaryLlm(globalObject);
        } catch {
            llm = null;
        }
    }

    if (!llm || typeof llm.request !== 'function') {
        return fallbackCompile('secondary_llm_unavailable');
    }

    try {
        const res = await llm.request({
            leaseKey: BLUEPRINT_DIRECTOR_LEASE_KEY,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            maxTokens: 900,
            temperature: 0.45,
        });

        const rawText = typeof res === 'string' ? res : (res?.text || res?.content || '');
        if (!res?.ok && !rawText) {
            return fallbackCompile(res?.error || 'secondary_llm_request_failed');
        }

        const parsed = extractBlueprintJson(rawText);
        if (!parsed || typeof parsed !== 'object') {
            return fallbackCompile('invalid_json_response');
        }

        const enrichedDraft = {
            ...parsed,
            kind: parsed.kind || resolvedKind,
            proposerName: parsed.proposerName || proposerName,
            originReason: parsed.originReason || cleanProposal,
        };

        const compiled = compileCustomBlueprint(enrichedDraft, {
            era,
            existingIds,
            capStrategy,
        });
        if (!compiled.ok || !compiled.blueprint) {
            return fallbackCompile('compile_failed');
        }

        return {
            ok: true,
            source: 'llm',
            fallbackReason: null,
            blueprint: compiled.blueprint,
            balanceReport: compiled.balanceReport,
            warnings: compiled.warnings,
            rawDraft: enrichedDraft,
        };
    } catch (err) {
        return fallbackCompile(err?.message || 'secondary_llm_exception');
    }
}
