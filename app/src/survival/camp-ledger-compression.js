// 只用已发布血统和确定性账本判断覆盖范围，不读取表、宿主或草稿。
export function resolveLedgerCursor(state, confirmed = []) {
    const floors = state.ledgerFloors;
    const positions = new Map(floors.map((floor, i) => [floor.turnId, i]));
    let through = 0;
    let last = -1;
    for (const batch of confirmed) {
        const end = positions.get(batch.turnId);
        const anchor = positions.get(batch.anchorTurnId);
        // 其他分支和已回退的批次不在这条血统上。仍可继承分叉前的完整前缀。
        if (end === undefined || anchor === undefined) continue;
        if (batch.firstSeq !== through + 1 || batch.lastSeq < batch.firstSeq
            || floors[end].through !== batch.lastSeq
            || state.chronicles[through]?.id !== batch.firstId
            || state.chronicles[batch.lastSeq - 1]?.id !== batch.lastId
            || state.chronicles[batch.lastSeq - 1]?.writeSeq !== batch.lastSeq) break;
        through = batch.lastSeq;
        last = end;
    }
    const batches = new Map();
    for (let i = 0; i <= last; i++) {
        const { turnId, batchId } = floors[i];
        if (batchId) batches.set(turnId, batchId);
    }
    return { through, batches };
}

// 楼层必须同时命中回合与原始程序块；记录按写入顺序而非游戏日或显示位置判断。
export function isLedgerCovered(cursor, item) {
    if (!cursor) return false;
    if (item.batchId) return cursor.batches.get(item.turnId) === item.batchId;
    return item.writeSeq > 0 && item.writeSeq <= cursor.through;
}

export function ledgerBatchBoundary(entries, turnId) {
    const first = entries[0];
    const last = entries.at(-1);
    return {
        firstId: first.id, firstSeq: first.writeSeq, lastId: last.id, lastSeq: last.writeSeq, turnId,
        batchId: `ledger:${encodeURIComponent(first.id)}:${encodeURIComponent(last.id)}`,
    };
}
