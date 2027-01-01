// DOM 测试与浏览器验收共用：真实事件回放、营地面板、草稿预览，不依赖发布产物。
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';

export async function mountBlueprintEvent(win, pendingItems = []) {
    const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
    const scope = { sessionId: 'story', branchId: 'main', headTurnId: 't1' };
    const eventId = 'salvage';
    const title = '废厂里的最后一张图纸';
    const outcomeText = '你从停转的机床背后抽出一卷油纸。齿轮锈成了一团，纸上的尺寸和标记却还清晰。';
    const input = formatTurnBlock({ batchId: 'story', ops: [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'story' },
        { v: 1, op: 'event-spawn', eventId, title, summary: '旧厂房深处还有一台机床。', badgeLabel: '旧厂',
            kind: 'anomaly', day: 1, choices: [{ id: 'salvage', label: '查看机床' }] },
        { v: 1, op: 'event-afterword', eventId },
    ] }).block;
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null, input,
        body: `${outcomeText}[surv:event-resolve|${eventId}|找到图纸|蓝图:科技]` }];
    const draftsStore = {
        async enqueueOp(_, op) {
            const id = `pick-${pendingItems.length}`;
            pendingItems.push({ id, op });
            return { ok: true, id };
        },
    };
    const replayCampWithDrafts = async () => {
        const pendingOps = pendingItems.map(i => i.op);
        return { ok: true, config, scope, pendingOps, pendingItems, snapshot: { status: 'published', turns },
            ...replayWithPendingDrafts(turns, pendingOps, config, scope) };
    };
    const panel = createCampPanel({ global: win, replayCampWithDrafts, draftsStore });
    const opened = await panel.open({ primaryMode: true, outcomeModal: { eventId, title, kind: 'anomaly',
        subtitle: '事件结案', outcomeText, badgeLabel: '处置落定' } });
    if (!opened.ok) throw new Error(opened.reason);
    return { panel, pendingItems, replayCampWithDrafts, root: win.document.querySelector('#igs-survival-camp-panel') };
}
