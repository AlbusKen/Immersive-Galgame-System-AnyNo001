// 幸存者体力（stamina）与精力（energy）纯函数规则引擎（零外部依赖，避免循环引用）。
// 设计目标：
// - 体力（0..100）：体能负荷（施工、农耕/拆解/防御值守、外出探险、战斗、体力型设施动作、加班、断粮缺水）；
// - 精力（0..100）：精神专注与心神（长班值守、医疗/工程、夜哨、袭击与危机惊吓、无床睡地铺、低士气）；
// - 任一项跌破 60 进入疲惫，跌破 30 进入力竭（效率骤降、过判定减值），归零仍强撑工作/断粮将持续累加过劳重伤甚至过劳致死；
// - 撤下岗位休整、回帐篷小憩、火塘围炉、切「休整令」且有床位与饱食供水时可稳定恢复。

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

export function ensureSurvivorVitals(surv) {
    if (!surv || typeof surv !== 'object') {
        return { stamina: 100, energy: 100, exhaustionDays: 0 };
    }
    if (!Number.isFinite(Number(surv.stamina))) surv.stamina = 100;
    else surv.stamina = clamp(Math.round(Number(surv.stamina)), 0, 100);

    if (!Number.isFinite(Number(surv.energy))) surv.energy = 100;
    else surv.energy = clamp(Math.round(Number(surv.energy)), 0, 100);

    if (!Number.isFinite(Number(surv.exhaustionDays)) || Number(surv.exhaustionDays) < 0) {
        surv.exhaustionDays = 0;
    } else {
        surv.exhaustionDays = Math.floor(Number(surv.exhaustionDays));
    }
    return {
        stamina: surv.stamina,
        energy: surv.energy,
        exhaustionDays: surv.exhaustionDays,
    };
}

export function getSurvivorVitalTier(surv) {
    const v = ensureSurvivorVitals(surv);
    const minVal = Math.min(v.stamina, v.energy);
    if (minVal <= 0) {
        return {
            tier: 'collapsed',
            label: '力竭崩溃',
            tone: 'bad',
            workMult: 0.55,
            checkMod: -5,
            atRisk: true,
            stamina: v.stamina,
            energy: v.energy,
        };
    }
    if (minVal < 30) {
        return {
            tier: 'exhausted',
            label: '严重透支',
            tone: 'bad',
            workMult: 0.75,
            checkMod: -3,
            atRisk: true,
            stamina: v.stamina,
            energy: v.energy,
        };
    }
    if (minVal < 60) {
        return {
            tier: 'tired',
            label: '略显疲惫',
            tone: 'warn',
            workMult: 0.9,
            checkMod: -1,
            atRisk: false,
            stamina: v.stamina,
            energy: v.energy,
        };
    }
    return {
        tier: 'fresh',
        label: '状态充沛',
        tone: 'good',
        workMult: 1.0,
        checkMod: 0,
        atRisk: false,
        stamina: v.stamina,
        energy: v.energy,
    };
}

export function adjustSurvivorVitals(surv, { staminaDelta = 0, energyDelta = 0 } = {}) {
    ensureSurvivorVitals(surv);
    const sBefore = surv.stamina;
    const eBefore = surv.energy;
    surv.stamina = clamp(Math.round(sBefore + (Number(staminaDelta) || 0)), 0, 100);
    surv.energy = clamp(Math.round(eBefore + (Number(energyDelta) || 0)), 0, 100);
    if (surv.stamina > 0 && surv.energy > 0) {
        surv.overworkWarned = false;
    }
    if (surv.stamina >= 35 && surv.energy >= 35) {
        surv.exhaustionDays = 0;
    }
    return {
        stamina: surv.stamina,
        energy: surv.energy,
        staminaDelta: surv.stamina - sBefore,
        energyDelta: surv.energy - eBefore,
        tier: getSurvivorVitalTier(surv),
    };
}
