import { minionCellHtml } from './combat-resource-bar.js';

// 锚点属于主战者资源栏。重绘时移回同一个节点，不能拿已结算的新犬覆盖旧犬的承伤和退场。
export function createMinionStage({ doc, art, later, sfx, reduced, lowQuality }) {
    const title = art ? '机犬' : '随从';
    let anchor;
    let value;
    let cell;
    let reserved = false;
    const paint = (pose = 'idle') => {
        cell?.remove();
        cell = null;
        if (!value || !anchor) return;
        const content = doc.createElement('span');
        content.innerHTML = minionCellHtml(value, art, pose, lowQuality());
        cell = content.firstElementChild;
        anchor.prepend(cell);
    };
    function attach(body) {
        const slot = body.querySelector('.igs-minion-slot');
        if (!slot) return;
        reserved = true;
        if (anchor) slot.replaceWith(anchor);
        else { anchor = slot; paint(); }
    }
    function text(label) {
        const n = doc.createElement('span');
        n.className = 'igs-minion-value';
        n.textContent = label;
        if (anchor.lastElementChild?.previousElementSibling?.previousElementSibling?.classList.contains('igs-minion-value')) anchor.querySelector('.igs-minion-value')?.remove();
        anchor.appendChild(n);
        later(() => n.remove(), 960);
    }
    function cue(e) {
        if (!anchor) return;
        const still = reduced();
        const low = lowQuality();
        const rich = !still && !low;
        if (e.type === 'empty-order') {
            if (!value) { text(art ? '无犬' : '无随从'); sfx('battle-miss'); }
            return;
        }
        if (e.type === 'minion-down') {
            const exit = cell?.cloneNode(true);
            value = null;
            paint();
            if (art && !low) {
                const offline = doc.createElement('img');
                offline.src = art.offline;
                offline.alt = '停机';
                offline.className = 'igs-minion-offline';
                anchor.appendChild(offline);
                later(() => offline.remove(), 140);
            }
            if (exit) {
                exit.removeAttribute('data-res');
                exit.removeAttribute('tabindex');
                exit.setAttribute('aria-hidden', 'true');
                exit.className = 'igs-minion-exit';
                exit.replaceChildren(exit.querySelector('.igs-minion-body'));
                anchor.prepend(exit);
                if (!still) exit.classList.add(low ? 'is-dim' : 'is-shutdown');
                later(() => exit.remove(), 140);
            }
            text(e.sacrificed ? '牺牲' : art ? '停机' : '倒下');
            sfx(e.sacrificed ? 'battle-card-discard' : 'battle-debuff');
            return;
        }
        let pose = 'idle';
        if (e.type === 'summon') {
            const gain = e.hp - (value?.hp || 0);
            value = { hp: e.hp, maxHp: e.maxHp };
            text(e.fresh ? `${title} +${gain}` : `+${gain}`);
            sfx(e.fresh ? 'battle-buff' : 'battle-heal');
        } else if (e.type === 'minion-loss') {
            value = { hp: e.hp, maxHp: value?.maxHp || e.amount + e.hp };
            pose = 'guard';
            text(`代挡 −${e.amount}`);
        } else if (e.type === 'minion-strike') pose = 'pounce';
        paint(rich ? pose : 'idle');
        if (!still && cell) {
            const active = cell;
            active.classList.add(rich ? `is-${pose}` : 'is-dim');
            later(() => { if (cell === active) paint(); }, 260);
        }
    }
    return {
        attach, cue,
        get present() { return Boolean(reserved || value); },
        reserve() { reserved = true; },
        seed(initial) { value = initial ? { ...initial } : null; },
        reset() { anchor = cell = value = null; reserved = false; },
    };
}
