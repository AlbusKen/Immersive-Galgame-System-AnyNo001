export function createLandscapeFullscreen({ global, isSurvivalUiOpen }) {
    const doc = global.document;
    const touch = global.matchMedia?.('(pointer: coarse)');
    let attempted = false;
    let pendingRequest = null;
    let exiting = false;

    function onClick() {
        if (!touch?.matches || attempted || pendingRequest || exiting || doc.fullscreenElement || !isSurvivalUiOpen()) return;
        attempted = true;
        if (!doc.documentElement?.requestFullscreen) return;
        // 触屏的用户激活在 click 捕获阶段可用，不能等面板异步处理后再请求。
        try {
            pendingRequest = Promise.resolve(doc.documentElement.requestFullscreen())
                .catch(() => {})
                .finally(() => { pendingRequest = null; });
        } catch { /* 被拒绝时保持原布局，本次界面不重试。 */ }
    }

    function onFullscreenChange() {
        if (doc.fullscreenElement) return;
        if (!exiting && isSurvivalUiOpen()) attempted = true;
        exiting = false;
    }

    async function exitFullscreen() {
        attempted = false;
        // 首次点击本身也可能是返回酒馆，此时全屏请求尚未完成。
        if (!doc?.fullscreenElement && pendingRequest) await pendingRequest;
        if (exiting || !doc?.fullscreenElement || !doc.exitFullscreen) return;
        exiting = true;
        try {
            await doc.exitFullscreen();
        } catch {
            exiting = false;
        }
    }

    function destroy() {
        doc?.removeEventListener?.('click', onClick, true);
        doc?.removeEventListener?.('fullscreenchange', onFullscreenChange);
        return exitFullscreen();
    }

    doc?.addEventListener?.('click', onClick, true);
    doc?.addEventListener?.('fullscreenchange', onFullscreenChange);
    return { exitFullscreen, destroy };
}
