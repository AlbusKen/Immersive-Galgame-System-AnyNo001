import { isUnderTreatment } from './injury-care.js';

function includesLead(exp) {
    return exp.spire || exp.mode === 'led' || exp.leader === 'lead' || exp.squad?.includes('lead');
}

// 只由活跃远征投影在途名单，成员和秩序规则共用。
export function activeSquadIds(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp?.status !== 'active') continue;
        if (includesLead(exp)) out.add('lead');
        if (exp.leader) out.add(exp.leader);
        for (const id of exp.squad || []) out.add(id);
    }
    return out;
}

export function protagonistTrip(state) {
    return Object.values(state?.expeditions?.byId || {}).find(exp => exp?.status === 'active' && includesLead(exp));
}

export function isProtagonistAway(state) {
    return Boolean(protagonistTrip(state));
}

// 在营者包括正在疗伤的成员：无法参战，但仍身处沦陷现场。
export function campResidents(state) {
    const away = activeSquadIds(state);
    return Object.values(state?.survivors?.byId || {})
        .filter(s => s?.status === 'member' && !away.has(s.id));
}

export function campDefenders(state) {
    return campResidents(state).filter(s => !isUnderTreatment(state.camp, s.id));
}
