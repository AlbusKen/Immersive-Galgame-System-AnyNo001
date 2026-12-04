// 营地士气共享读取与增量工具（P71/P91 修复）：
// 严格区分“士气为 0”与“士气缺失/非有限值”，杜绝 `(Number(camp.morale) || 60)` 将 0 误判为缺省 60。

export const DEFAULT_MORALE = 60;

/**
 * 读取营地士气：仅当输入为 null / undefined / 空串 / 布尔值 / 非有限数值时回退默认值；
 * 合法有限数值（包括 0）一律按原值返回并钳制到 [0, 100]。
 */
export function readMorale(raw, fallback = DEFAULT_MORALE) {
    if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') {
        return fallback;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, n));
}
