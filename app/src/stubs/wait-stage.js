// 生存版禁用桩：wait-stage-*、scmj/**、立直/川麻及等待小游戏全部模块。
import { disabledController, featureDisabled, noopUnsubscribe } from './feature-disabled.js';

export const WAIT_STAGE_STYLE_TEXT = '';

export function buildWaitStageModel() { return null; }
export function createWaitStageRuntime() {
    return {
        ...disabledController(),
        syncSettings: () => featureDisabled(),
        enterWait: () => featureDisabled(),
        update: () => featureDisabled(),
        replyArrived: () => false,
        holdFloorImages: () => featureDisabled(),
        showFailure: () => false,
        showSlow: () => featureDisabled(),
        isOpen: () => false,
        isPlaying: () => false,
        hasGame: () => false,
    };
}
export function getWaitStageGamePack() { return null; }
export function subscribeWaitStageGamePack() { return noopUnsubscribe(); }

export function createWaitGamesApi() {
    return {
        register: () => featureDisabled(),
        unregister: () => featureDisabled(),
        open: () => featureDisabled(),
        list: () => [],
        get: () => null,
    };
}

export function installWaitStageGames() { return featureDisabled(); }
export function uninstallWaitStageGames() { return featureDisabled(); }

export function createGamePointsRound() {
    return {
        record: () => featureDisabled(),
        settle: () => featureDisabled(),
        rounds: () => [],
    };
}

export function createMahjongPointsRound() {
    return {
        record: () => featureDisabled(),
        settle: () => featureDisabled(),
        rounds: () => [],
    };
}
