// 生存版禁用 IGS 通用新手配置引导条（「首次使用？跟着引导完成基础配置吧！」）：
// 生存版开局走「开场白 -> 主角捏脸 -> 全屏序章 -> 据点建设主界面」专属引导，不需要通用设置引导弹窗。

export const ONBOARDING_ACTIONS = Object.freeze([
    'onboarding-start',
    'onboarding-next',
    'onboarding-return',
    'onboarding-prev',
    'onboarding-skip',
    'onboarding-finish',
    'onboarding-quiz-apply',
]);

export const DEFAULT_QUIZ_ANSWERS = Object.freeze({
    types: [],
    level: 'standard',
    sound: ['fx', 'ui', 'typing'],
    adult: 'no',
});

export function ensureOnboardingStyle() {
    // 生存版不挂载新手引导条样式
}

export function createOnboardingController() {
    return {
        syncInvite() { return false; },
        chooseInvite() { return { ok: true }; },
        handleAction() { return null; },
        mountInSettings() {},
        keydown() { return false; },
        onSettingsClosed() {},
        getState() { return { answered: true, step: null, disabled: true }; },
    };
}
