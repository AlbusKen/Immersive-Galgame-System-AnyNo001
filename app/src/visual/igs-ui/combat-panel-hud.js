import { intentView } from './combat-panel-model.js';
import { energyHtml, intentHtml, unitBadgesHtml } from './combat-panel-render.js';
import { resourceBarHtml } from './combat-resource-bar.js';

// 只保存展示字段。手牌、目标和可用性始终读真实状态；机犬交给独立的资源锚点。
export function hudFrame(b) {
    const units = new Map();
    for (const u of [...b.allies, ...b.enemies]) {
        units.set(u.id, { intent: u.intent, block: u.block, statuses: u.statuses, powers: u.powers });
    }
    const hero = b.allies.find(u => u.id === b.heroId);
    return { turn: b.turn, energy: b.energy, energyPerTurn: b.energyPerTurn, res: hero?.res, units };
}

export function showHeldHud(b, frame) {
    b.turn = frame.turn;
    b.energy = frame.energy;
    b.energyPerTurn = frame.energyPerTurn;
    for (const u of [...b.allies, ...b.enemies]) {
        Object.assign(u, frame.units.get(u.id));
        if (u.id === b.heroId) u.res = frame.res;
    }
}

// 段内事件只推进有明确信息的显示量；没有逐步事件的字段（如回合衰减）在动作末拍校准。
export function stepHud(prev, events, action) {
    const { battle, final, challenge } = action;
    const next = { ...prev, units: new Map(prev.units) };
    const hero = battle.controlledId;
    for (const e of events) {
        if (e.type === 'turn-start') {
            next.turn = e.turn;
            next.energy = final.energyPerTurn;
        }
        if (e.unitId === hero) {
            if (e.type === 'card' || e.type === 'hero-skill') next.energy -= e.cost || 0;
            if (e.type === 'energy') next.energy += e.amount;
            if (['radiance', 'momentum', 'focus', 'forge', 'stance'].includes(e.type)) {
                next.res = { ...next.res, [e.type]: e.type === 'stance' ? e.to : e.value };
            }
            if (['channel', 'evoke', 'orb-slot'].includes(e.type)) next.res = { ...next.res, orbs: final.res?.orbs };
        }
        const id = e.target || e.unitId;
        const u = next.units.get(id);
        if (!u) continue;
        if (e.type === 'block') next.units.set(id, { ...u, block: u.block + e.amount });
        if (e.type === 'damage' && e.blocked) next.units.set(id, { ...u, block: Math.max(0, u.block - e.blocked) });
        if (e.type === 'status' || e.type === 'cleanse' || e.type === 'artifact') {
            next.units.set(id, { ...u, statuses: final.units.get(id)?.statuses || [] });
        }
        if (e.type === 'intent' && battle.units[id]?.side === 'enemy') {
            // 同一单位可能连续行动，按这次事件的技能和目标重新取描述。
            const intent = intentView({ ...battle, intents: { [id]: e } }, id, challenge);
            next.units.set(id, { ...u, intent });
        }
    }
    return next;
}

// 只替换变化的局部，不重绘手牌、立绘或行动条。
export function paintHud(body, unitEl, minion, animateEnergy, pulse, challenge, prev, next) {
    if (!body) return;
    if (prev.turn !== next.turn) {
        const label = body.querySelector('.igs-combat-round');
        if (label) label.textContent = `第 ${next.turn} 回合`;
        body.querySelector('.igs-combat-field')?.setAttribute('data-turn', next.turn);
    }
    if (prev.energy !== next.energy || prev.energyPerTurn !== next.energyPerTurn) {
        const energy = body.querySelector('.igs-combat-energy');
        if (energy) {
            energy.outerHTML = energyHtml(next, challenge);
            animateEnergy(body);
            pulse(body.querySelector('.igs-combat-energy-orb'), 'energy');
        }
    }
    if (prev.res !== next.res) {
        const opts = { minionSlot: minion.present };
        const html = resourceBarHtml(next.res, opts);
        if (html !== resourceBarHtml(prev.res, opts)) {
            const row = body.querySelector('.igs-combat-res');
            if (row) row.outerHTML = html;
            else body.querySelector('.igs-combat-hero')?.insertAdjacentHTML('beforeend', html);
            if (minion.present) minion.attach(body);
        }
    }
    for (const [id, u] of next.units) {
        const old = prev.units.get(id);
        if (!old || old === u) continue;
        const el = unitEl(id);
        if (!el) continue;
        if (old.intent !== u.intent) {
            const html = u.intent ? intentHtml(u.intent) : '';
            if (html !== (old.intent ? intentHtml(old.intent) : '')) {
                el.querySelector('.igs-combat-intent')?.remove();
                if (html) el.insertAdjacentHTML('afterbegin', html);
            }
        }
        const size = el.dataset.size;
        const badges = unitBadgesHtml(u, size);
        if (badges !== unitBadgesHtml(old, size)) {
            const info = el.querySelector('.igs-combat-unit-info');
            info?.querySelector('.igs-combat-unit-badges')?.remove();
            if (badges) info?.insertAdjacentHTML('afterbegin', badges);
        }
    }
}
