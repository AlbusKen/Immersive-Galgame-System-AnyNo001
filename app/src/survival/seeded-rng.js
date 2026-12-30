// 确定性 FNV-1a 32-bit 哈希 + Mulberry32 PRNG
export function hashSeed32(text) {
    const str = String(text ?? '');
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

export function createSeededRng(seed) {
    let state = hashSeed32(seed);
    return {
        seed: String(seed),
        next() {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        },
        int(min, max) {
            const lo = Math.ceil(min);
            const hi = Math.floor(max);
            if (hi <= lo) return lo;
            return lo + Math.floor(this.next() * (hi - lo + 1));
        },
        pickWeighted(items, weightFn = (it) => it.weight || 1) {
            const list = Array.isArray(items) ? items : [];
            let total = 0;
            for (const item of list) total += Math.max(0, Number(weightFn(item)) || 0);
            if (total <= 0) return null;
            let roll = this.next() * total;
            for (const item of list) {
                const w = Math.max(0, Number(weightFn(item)) || 0);
                roll -= w;
                if (roll < 0) return item;
            }
            return list[list.length - 1] || null;
        },
    };
}
