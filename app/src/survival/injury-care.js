// 轻伤上限沿用成员卡 describeInjuryTier；旧战报可能用 minor 包着「重伤」标签。
export const INJURY_CARE = Object.freeze({
    lightLimit: 30, days: 3, natural: 1, success: 35, failure: 12,
});

export function isWoundedMember(s) {
    return s?.status === 'member' && (s.injury > 0 || (Array.isArray(s.wounds) && s.wounds.length > 0));
}

export function treatmentJob(camp) {
    return camp?.workQueue?.find(job => job?.status === 'running'
        && job.kind === 'building-use' && job.actionId === 'treat_wounded');
}

export function treatmentTarget(camp) {
    return treatmentJob(camp)?.targetSurvivorId;
}

export function isUnderTreatment(camp, id) {
    return Boolean(id && treatmentTarget(camp) === id);
}

export function isHeavyWound(wound) {
    return ['heavy', 'severe'].includes(wound?.severity) || /重伤|重度|重创|倒地/.test(wound?.label || wound);
}

// 尖塔有持久生命值，治疗后同步实际恢复量，否则下一份战报会把旧伤算回来。
export function easeInjury(member, amount) {
    const before = Number(member.injury) || 0;
    const recovered = Math.min(before, amount);
    if (recovered > 0) {
        member.injury = before - recovered;
        if (member.maxHp > 0 && Number.isFinite(member.hp)) {
            member.hp = Math.max(member.hp, Math.round(member.maxHp * (1 - member.injury / 100)));
        }
    }
    delete member.lightInjuryDays;
    return recovered;
}

// 逐人累计轻伤日，不按全局日期取余，避免刚受伤就碰上第三天。
export function settleLightInjury(member, shortage) {
    if (!isWoundedMember(member)) return null;
    if (shortage || member.injury >= INJURY_CARE.lightLimit
        || member.wounds?.some(w => !['minor', 'light'].includes(w?.severity) || isHeavyWound(w))) {
        delete member.lightInjuryDays;
        return null;
    }
    member.lightInjuryDays = (member.lightInjuryDays || 0) + 1;
    if (member.lightInjuryDays < INJURY_CARE.days) return null;
    const recovered = easeInjury(member, INJURY_CARE.natural);
    const cured = !recovered && member.wounds.shift();
    return {
        survivorId: member.id, name: member.name || member.id, recovered, remaining: member.injury || 0,
        ...(cured ? { curedWound: cured.label || '战伤' } : {}),
    };
}
