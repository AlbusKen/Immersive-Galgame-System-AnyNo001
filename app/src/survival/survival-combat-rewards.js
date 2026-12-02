// 生存版零层战后翻牌奖励与每 5 胜删卡/升级规划器（纯函数，零物理写楼、零 LLM 等待）：
// 复用 IGS 原生 rewards.js / flip.js / ledger.js / fixed-cards / relics，将离线确定的 3~4 槽翻牌奖励、
// 卡牌三选一、遗物/装备/刻印与每满 5 场普通胜利的删卡（purge）+ 免费升级（card-upgrade）
// 完整接入生存模式并通过零层 combatLedger（combat-panel table-append op）落盘持久化。

import { planRewardSlots } from '../combat/rewards.js';
import { planRewardMarks, settleRewardOffer } from '../combat/reward-cards.js';
import { fixedCard, FIXED_GENERAL_CARDS, fixedClassPool } from '../combat/fixed-cards/index.js';
import { resolveRelic, relicText } from '../combat/relics/draw.js';
import { upgradedCardFace } from '../combat/card-upgrade.js';
import { purgeChance, SURVIVAL_COMBAT_TAG_HASH, upgradableRows, upgradeChance } from '../combat/ledger.js';
import { battlePoints, PURGE_COST_VERSION, REROLL_COST } from '../combat/points.js';
import { hash32 } from '../combat/random.js';
import { reportIdFor } from '../combat/report.js';

const PURGE_KEYWORD_KEYS = Object.freeze(['unplayable', 'innate', 'retain', 'ethereal', 'sly', 'replay', 'radiance', 'temp', 'onDiscard']);

const INSCRIPTION_LABELS = Object.freeze({
    keen: '锐锋刻印',
    sturdy: '坚壁刻印',
    swift: '迅捷刻印',
    frugal: '省力刻印',
    echo: '回响刻印',
    retain: '保留刻印',
    innate: '固有刻印',
});

const WASTELAND_GEAR_CATALOG = Object.freeze({
    weapon: [
        { id: 'surv_w_pipe', name: '铆钉撬棍', bonus: { ability: 'str', amount: 1 }, passive: { id: 'p_pipe', name: '破甲重击', trigger: 'battle-start', effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }] }, description: '加固铁管焊成的重手近战武器，开战即添一分狠劲。' },
        { id: 'surv_w_carbine', name: '改装土猎枪', bonus: { ability: 'dex', amount: 2 }, passive: { id: 'p_carbine', name: '先手瞄准', trigger: 'battle-start', effects: [{ op: 'draw', amount: 1 }] }, description: '旧公路巡逻队遗留的短管步枪，开战额外多抓一张手牌。' },
        { id: 'surv_w_sawblade', name: '锯齿战刃', bonus: { ability: 'str', amount: 2 }, passive: { id: 'p_saw', name: '锯刃威慑', trigger: 'battle-start', effects: [{ op: 'status', status: 'vulnerable', stacks: 1, target: 'all-enemies' }] }, description: '废铁厂切割片磨出的宽刃，一出手便令敌军露出破绽。' },
    ],
    armor: [
        { id: 'surv_a_plate', name: '拼接防刺背心', bonus: { ability: 'con', amount: 1 }, passive: { id: 'p_plate', name: '铁片护胸', trigger: 'battle-start', effects: [{ op: 'block', amount: 7, target: 'self' }] }, description: '铆接路牌与帆布制成的护甲，开局稳稳挡下一轮流弹。' },
        { id: 'surv_a_coat', name: '防风硬皮大衣', bonus: { ability: 'con', amount: 2 }, passive: { id: 'p_coat', name: '厚皮减震', trigger: 'turn-end', effects: [{ op: 'block', amount: 3, target: 'self' }] }, description: '内衬海绵与旧轮胎皮的废土长衣，回合末自动补一层掩护。' },
        { id: 'surv_a_riot', name: '旧警用防暴甲', bonus: { ability: 'con', amount: 2 }, passive: { id: 'p_riot', name: '铁壁反刺', trigger: 'battle-start', effects: [{ op: 'block', amount: 9, target: 'self' }, { op: 'status', status: 'thorns', stacks: 2, target: 'self' }] }, description: '难得保存完好的防暴护具，开战构筑反击护盾。' },
    ],
    accessory: [
        { id: 'surv_ac_compass', name: '黄铜行军罗盘', bonus: { ability: 'wis', amount: 1 }, passive: { id: 'p_comp', name: '战局预判', trigger: 'battle-start', effects: [{ op: 'draw', amount: 1 }] }, description: '指针依然精准的旧世罗盘，让你在混战中先人一步看清局势。' },
        { id: 'surv_ac_kit', name: '野战急救腰包', bonus: { ability: 'int', amount: 2 }, passive: { id: 'p_kit', name: '便携包扎', trigger: 'turn-end', effects: [{ op: 'heal', amount: 2, target: 'self' }] }, description: '装满止血棉与消毒安瓿的腰包，每回合末稳步回复生命。' },
        { id: 'surv_ac_radio', name: '高频战术耳机', bonus: { ability: 'dex', amount: 2 }, passive: { id: 'p_radio', name: '战术协同', trigger: 'battle-start', effects: [{ op: 'status', status: 'dexterity', stacks: 1, target: 'self' }] }, description: '能在风沙噪声中捕捉敌方脚步声的旧军用耳机。' },
    ],
});

const WASTELAND_ITEM_CATALOG = Object.freeze([
    { id: 'surv_it_medshot', name: '速效急救针', count: 1, effects: [{ op: 'heal', amount: 18, target: 'ally' }], description: '战地高浓度止血强心剂，立刻恢复 18 点生命。' },
    { id: 'surv_it_grenade', name: '废土破片雷', count: 1, effects: [{ op: 'damage', amount: 14, target: 'all-enemies' }, { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' }], description: '土法装填铁钉的手雷，对全体敌人造成伤害并施加易伤。' },
    { id: 'surv_it_smoke', name: '掩护烟雾罐', count: 1, effects: [{ op: 'block', amount: 12, target: 'self' }, { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' }], description: '拉环瞬间释放浓烟，获得高额格挡并削弱全体敌人。' },
    { id: 'surv_it_adren', name: '提神肾上腺素', count: 1, effects: [{ op: 'energy', amount: 2 }, { op: 'draw', amount: 2 }], description: '立刻回复 2 点能量并抽 2 张牌，绝境翻盘利器。' },
]);

const WASTELAND_KEEPSAKES = Object.freeze([
    { name: '锈蚀铜怀表', origin: '从敌军首领衣袋里翻出的停摆怀表，或许能卖给行商换些积分。' },
    { name: '旧世军用徽章', origin: '磨损严重的金属肩章，见证着荒原上曾经的秩序。' },
    { name: '密封燃油打火机', origin: '刻着模糊公路编号的黄铜打火机，擦拭后依然能点出火苗。' },
    { name: '老式胶片相机', origin: '镜头微裂但机身完好，里面还留着半卷未冲洗的胶片。' },
]);

function pickFrom(list, seed) {
    if (!Array.isArray(list) || !list.length) return null;
    return list[hash32(seed) % list.length];
}

function cloneCardForSlot(card) {
    if (!card) return null;
    return JSON.parse(JSON.stringify(card));
}

function materializeCardSlot(slot, seed, heroView) {
    const archetype = slot.archetype || heroView?.classProfile?.archetype || 'warrior';
    const classPool = fixedClassPool(archetype);
    const generalPool = FIXED_GENERAL_CARDS;
    const allPool = [...classPool, ...generalPool];
    const choices = [];
    const usedIds = new Set();

    for (const id of Array.isArray(slot.fixedIds) ? slot.fixedIds : []) {
        const c = fixedCard(id);
        if (c && !usedIds.has(c.id)) {
            choices.push(cloneCardForSlot(c));
            usedIds.add(c.id);
        }
    }

    const wantCount = Math.max(3, choices.length || 3);
    const lootRarities = new Set(['common', 'uncommon', 'rare']);
    const rarityFirst = allPool.filter((c) => !usedIds.has(c.id) && c.rarity === slot.rarity && lootRarities.has(c.rarity));
    const fallbackPool = allPool.filter((c) => !usedIds.has(c.id) && lootRarities.has(c.rarity));
    const candidates = [...rarityFirst, ...fallbackPool];

    let step = 0;
    while (choices.length < wantCount && candidates.length > 0 && step < 40) {
        const idx = hash32(`${seed}|card-fill|${slot.index}|${step}`) % candidates.length;
        const picked = candidates.splice(idx, 1)[0];
        if (picked && !usedIds.has(picked.id)) {
            choices.push(cloneCardForSlot(picked));
            usedIds.add(picked.id);
        }
        step += 1;
    }

    if (choices.length === 0) return null;
    const primary = choices[0];
    const resolvedRarity = lootRarities.has(primary.rarity) ? primary.rarity : 'common';
    const marks = slot.inscribeCount > 0 ? planRewardMarks(choices, `${seed}|${slot.index}`, slot.inscribeCount) : undefined;
    return {
        index: slot.index,
        kind: 'card',
        rarity: resolvedRarity,
        name: String(primary.name || '战术卡牌').slice(0, 20),
        origin: '战后实战感悟与战术手册'.slice(0, 30),
        card: primary,
        choices,
        ...(marks ? { marks } : {}),
        ...(slot.upgradeNoDamage === true ? { upgradeNoDamage: true } : {}),
    };
}

function materializeGearSlot(slot, seed, encounterTitle = '') {
    const gSlot = slot.gearSlot || 'weapon';
    if (gSlot === 'treasure' && slot.relic?.relicId) {
        const resolved = resolveRelic(slot.relic.relicId, slot.relic.model);
        const desc = String(relicText(slot.relic) || resolved?.description || '荒原深处发掘的奇异遗物。').slice(0, 80);
        const gearName = String(resolved?.name || '荒原遗物').slice(0, 20);
        return {
            index: slot.index,
            kind: 'gear',
            rarity: slot.rarity || 'rare',
            name: gearName,
            origin: (encounterTitle ? `于「${encounterTitle}」缴获` : '战后废墟缴获').slice(0, 30),
            gear: {
                gearId: `rel_${slot.relic.relicId}_${slot.relic.model}_${hash32(`${seed}|${slot.index}`) % 9999}`,
                name: gearName,
                slot: 'treasure',
                description: desc,
                rarity: slot.rarity || 'rare',
                relic: { relicId: slot.relic.relicId, model: slot.relic.model },
            },
        };
    }

    const pool = WASTELAND_GEAR_CATALOG[gSlot] || WASTELAND_GEAR_CATALOG.weapon;
    const tpl = pickFrom(pool, `${seed}|gear|${slot.index}`) || pool[0];
    const suffix = hash32(`${seed}|gid|${slot.index}`).toString(36).slice(0, 5);
    return {
        index: slot.index,
        kind: 'gear',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: (encounterTitle ? `于「${encounterTitle}」缴获` : '战后废墟缴获').slice(0, 30),
        gear: {
            gearId: `${tpl.id}_${suffix}`,
            name: tpl.name.slice(0, 20),
            slot: gSlot === 'treasure' ? 'accessory' : gSlot,
            passive: JSON.parse(JSON.stringify(tpl.passive)),
            description: tpl.description.slice(0, 80),
            rarity: slot.rarity || 'common',
            bonus: { ...tpl.bonus },
        },
    };
}

function materializeItemSlot(slot, seed, encounterTitle = '') {
    const tpl = pickFrom(WASTELAND_ITEM_CATALOG, `${seed}|item|${slot.index}`) || WASTELAND_ITEM_CATALOG[0];
    return {
        index: slot.index,
        kind: 'item',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: (encounterTitle ? `于「${encounterTitle}」回收` : '战后回收补给').slice(0, 30),
        item: {
            itemId: tpl.id,
            name: tpl.name.slice(0, 20),
            count: tpl.count || 1,
            effects: JSON.parse(JSON.stringify(tpl.effects)),
            description: tpl.description.slice(0, 80),
        },
    };
}

function materializeKeepsakeSlot(slot, seed, encounterTitle = '') {
    const tpl = pickFrom(WASTELAND_KEEPSAKES, `${seed}|ks|${slot.index}`) || WASTELAND_KEEPSAKES[0];
    return {
        index: slot.index,
        kind: 'keepsake',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: tpl.origin.slice(0, 30),
        ...(slot.junk === true ? { junk: true } : {}),
    };
}

function materializeSlot(slot, seed, heroView, encounterTitle = '') {
    if (slot.kind === 'card') {
        const cardSlot = materializeCardSlot(slot, seed, heroView);
        if (cardSlot) return cardSlot;
        return materializeItemSlot({ ...slot, kind: 'item' }, seed, encounterTitle);
    }
    if (slot.kind === 'inscribe' && slot.cardId && slot.copyId && slot.inscription) {
        return {
            index: slot.index,
            kind: 'inscribe',
            rarity: slot.rarity || 'uncommon',
            name: `${INSCRIPTION_LABELS[slot.inscription] || '战术刻印'}`.slice(0, 20),
            origin: `为「${slot.cardName || slot.cardId}」铭刻强化`.slice(0, 30),
            inscription: slot.inscription,
            cardId: slot.cardId,
            copyId: slot.copyId,
            cardName: String(slot.cardName || slot.cardId).slice(0, 20),
        };
    }
    if (slot.kind === 'gear') return materializeGearSlot(slot, seed, encounterTitle);
    if (slot.kind === 'item') return materializeItemSlot(slot, seed, encounterTitle);
    return materializeKeepsakeSlot(slot, seed, encounterTitle);
}

function materializeSlotGroup(plannedSlots, seed, heroView, encounterTitle = '') {
    const list = (Array.isArray(plannedSlots) ? plannedSlots : []).map((slot) => materializeSlot(slot, seed, heroView, encounterTitle));
    // 生存版保底机制：每组翻牌至少含 1 个卡牌三选一槽位，让玩家每场战斗都有稳定肉鸽构筑正反馈
    if (list.length > 0 && !list.some((s) => s.kind === 'card')) {
        const replaceIdx = list.findIndex((s) => s.kind === 'keepsake');
        const idx = replaceIdx >= 0 ? replaceIdx : 0;
        const cardSlot = materializeCardSlot({
            index: idx,
            kind: 'card',
            rarity: list[idx]?.rarity || 'common',
            archetype: heroView?.classProfile?.archetype || 'warrior',
        }, `${seed}|guaranteed-card`, heroView);
        if (cardSlot) list[idx] = cardSlot;
    }
    return list.map((slot, idx) => ({ ...slot, index: idx }));
}

export function buildPurgeCardRows(deckEntries, catalog) {
    return (deckEntries || []).filter((row) => row.copyId).map((row) => {
        const definition = catalog?.get?.(row.cardId) || {};
        const card = row.upgraded ? upgradedCardFace(definition) : definition;
        const keywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => card[k] !== undefined && card[k] !== false).map((k) => [k, card[k]]));
        return {
            copyId: row.copyId,
            cardId: row.cardId,
            name: card.name || row.cardId,
            type: card.type || '',
            cost: card.cost ?? '',
            rarity: card.rarity || '',
            effects: card.effects || [],
            ...(row.upgraded ? { upgraded: true } : {}),
            ...(row.bonus ? { bonus: row.bonus } : {}),
            ...(row.inscription ? { inscription: row.inscription } : {}),
            ...(Object.keys(keywords).length ? { keywords } : {}),
        };
    });
}

export function buildUpgradeCardRows(rows, catalog) {
    return (rows || []).map((row) => {
        const card = catalog?.get?.(row.cardId) || {};
        const after = upgradedCardFace(card);
        const keywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => card[k] !== undefined && card[k] !== false).map((k) => [k, card[k]]));
        const upKeywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => after[k] !== undefined && after[k] !== false).map((k) => [k, after[k]]));
        return {
            copyId: row.copyId,
            cardId: row.cardId,
            name: card.name || row.cardId,
            type: card.type || '',
            rarity: card.rarity || '',
            cost: card.cost ?? '',
            effects: card.effects || [],
            upCost: after.cost ?? '',
            upEffects: after.effects || [],
            upKeywords,
            ...(row.bonus ? { bonus: row.bonus } : {}),
            ...(row.inscription ? { inscription: row.inscription } : {}),
            ...(Object.keys(keywords).length ? { keywords } : {}),
        };
    });
}

// 规划一场生存胜利的完整翻牌奖励上下文（含每 5 胜删卡 purge 与免费升级 upgrade）
export function buildSurvivalFlipContext({
    combatId,
    reportId = reportIdFor(String(combatId || '')),
    tier = 'normal',
    enemyTiers = ['normal'],
    encounterTitle = '',
    heroView = null,
    heroName = '主角',
    hpLost = 0,
    seedKey = '',
} = {}) {
    if (!heroView || heroView.kind !== 'deck-character') return null;
    const effectiveSeed = seedKey || String(combatId || 'surv-combat');
    const planned = planRewardSlots({
        combatId: String(combatId),
        randomKey: effectiveSeed,
        tier,
        enemyTiers: Array.isArray(enemyTiers) && enemyTiers.length ? enemyTiers : [tier],
        character: heroView,
        inscribe: true,
        candidates: true,
    });
    const offerRaw = {
        combatId: String(combatId),
        randomKey: effectiveSeed,
        tier: planned.tier,
        exp: planned.exp,
        reveal: planned.links?.reveal || 0,
        slots: materializeSlotGroup(planned.slots, `${effectiveSeed}|main`, heroView, encounterTitle),
        reserve: materializeSlotGroup(planned.reserve, `${effectiveSeed}|reserve`, heroView, encounterTitle),
        ...(planned.flipRelics?.length ? { flipRelics: planned.flipRelics } : {}),
        ...(planned.traitBias ? { traitBias: planned.traitBias } : {}),
        ...(planned.traitFlip ? { traitFlip: planned.traitFlip } : {}),
        ...(planned.traitHeld?.length ? { traitHeld: planned.traitHeld } : {}),
    };
    const offer = settleRewardOffer(offerRaw, hpLost);
    const winPoints = battlePoints(offer.tier || 'normal', String(combatId)) || 40;
    const currentPoints = (Number(heroView.points) || 0) + winPoints;

    // 每满 5 场普通胜利触发一次删卡（purge）与免费升级（upgrade）
    const pChance = purgeChance(heroView, reportId);
    let purge = null;
    if (pChance.reason !== 'combat-purge-not-due' && pChance.reason !== 'combat-purge-kind-mismatch') {
        const short = pChance.available && currentPoints < pChance.cost;
        const base = {
            battle: pChance.battle,
            cost: pChance.cost,
            available: pChance.available && !short,
            ...(short ? { reason: 'combat-points-insufficient' } : (pChance.reason ? { reason: pChance.reason } : {})),
        };
        purge = base.available ? { ...base, cards: buildPurgeCardRows(heroView.deckEntries, heroView.catalog) } : base;
    }

    const uChance = upgradeChance(heroView, reportId);
    let upgrade = null;
    if (uChance.reason !== 'combat-card-upgrade-not-due' && uChance.reason !== 'combat-card-upgrade-kind-mismatch') {
        const base = {
            battle: uChance.battle,
            available: uChance.available,
            ...(uChance.reason ? { reason: uChance.reason } : {}),
        };
        upgrade = base.available ? { ...base, cards: buildUpgradeCardRows(upgradableRows(heroView), heroView.catalog) } : base;
    }

    return {
        combatId: String(combatId),
        reportId,
        offer,
        winPoints,
        points: currentPoints,
        payer: true,
        characterId: heroView.id,
        character: heroView.name || heroName,
        heroName: heroView.name || heroName,
        hpLost,
        purge,
        upgrade,
        freeReroll: false,
    };
}

// 将本场生存胜利的经验/胜场、积分、翻牌战利品、满 5 胜删卡与升级编码为标准零层 IGS ledger 条目
export function buildSurvivalCombatLedgerEntries({
    flipContext,
    loot = null,
    purgeCard = null,
    upgradeCard = null,
    turnId = 'root',
    now = Date.now(),
} = {}) {
    if (!flipContext || !flipContext.characterId) return [];
    const { combatId, reportId, offer, characterId, winPoints, purge, upgrade } = flipContext;
    const baseOcc = (hash32(`surv-occ|${combatId}|${reportId}`) % 9000) + 10;
    const mkAnchor = (offset) => ({
        turnId: String(turnId || 'root'),
        tagHash: SURVIVAL_COMBAT_TAG_HASH,
        occurrence: baseOcc + offset,
    });
    const safePrefix = String(reportId || combatId).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
    const entries = [];

    // 1. 奖励单 offer
    entries.push({
        id: `soffer_${safePrefix}`,
        type: 'offer',
        character: characterId,
        anchor: mkAnchor(1),
        payload: offer,
        createdAt: now,
    });

    // 2. 战斗胜利经验与胜场计数（累计满 5 场触发删卡与升级）
    entries.push({
        id: `sexp_${safePrefix}`,
        type: 'exp',
        character: characterId,
        anchor: mkAnchor(2),
        payload: {
            amount: Math.max(10, Number(offer.exp) || 25),
            reason: `战斗:${reportId}`,
        },
        createdAt: now + 1,
    });

    // 3. 战斗胜利积分（可用于翻牌重抽与满 5 胜删卡费用）
    if (winPoints > 0) {
        entries.push({
            id: `spts_${safePrefix}`,
            type: 'battle-points',
            character: characterId,
            anchor: mkAnchor(3),
            payload: {
                amount: winPoints,
                tier: offer.tier || 'normal',
                combatId: String(combatId),
                reportId,
            },
            createdAt: now + 2,
        });
    }

    // 4. 翻牌选中战利品（卡牌三选一 / 装备 / 遗物 / 刻印 / 道具 / 杂物）
    if (loot && loot.slot) {
        const reserved = loot.set === 'reserve';
        const cost = reserved ? (flipContext.freeReroll ? 0 : REROLL_COST) : 0;
        entries.push({
            id: `sloot_${safePrefix}`,
            type: 'loot',
            character: characterId,
            anchor: mkAnchor(4),
            payload: {
                combatId,
                reportId,
                set: loot.set,
                slot: loot.slot,
                cost,
                ...(loot.pick !== undefined ? { pick: loot.pick } : {}),
                ...(loot.slot.kind === 'card' && loot.pick !== 'skip' ? { added: true } : {}),
            },
            createdAt: now + 3,
        });
    }

    // 5. 每 5 胜免费/积分删卡（purge）
    if (purgeCard && purge?.available) {
        entries.push({
            id: `spurge_${safePrefix}`,
            type: 'purge',
            character: characterId,
            anchor: mkAnchor(5),
            payload: {
                copyId: purgeCard.copyId,
                cost: Number(purge.cost) || 0,
                battle: purge.battle,
                reportId,
                costVersion: PURGE_COST_VERSION,
            },
            createdAt: now + 4,
        });
    }

    // 6. 每 5 胜免费升级（card-upgrade）
    if (upgradeCard && upgrade?.available) {
        entries.push({
            id: `supg_${safePrefix}`,
            type: 'card-upgrade',
            character: characterId,
            anchor: mkAnchor(6),
            payload: {
                copyId: upgradeCard.copyId,
                cardId: upgradeCard.cardId,
                battle: upgrade.battle,
                reportId,
            },
            createdAt: now + 5,
        });
    }

    return entries;
}
