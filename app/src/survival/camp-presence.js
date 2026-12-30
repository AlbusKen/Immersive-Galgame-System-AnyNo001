// 只由活跃远征投影在途名单，成员和秩序规则共用。
export function activeSquadIds(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp?.status !== 'active') continue;
        if (exp.spire || exp.mode === 'led') out.add('lead');
        if (exp.leader) out.add(exp.leader);
        for (const id of exp.squad || []) out.add(id);
    }
    return out;
}

export function isProtagonistAway(state) {
    return activeSquadIds(state).has('lead');
}
