// 起点和缩放只在起拖时量一次。路径使用舞台局部坐标；命中测试仍用指针的视口坐标。
export function createAimArc(doc, stage, base, rect, k, still) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('class', `igs-combat-aim${still ? '' : ' is-flowing'}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.appendChild(path);
    stage.appendChild(svg);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startX = (cx - base.left) / k;
    const startY = (cy - base.top) / k;
    return {
        remove: () => svg.remove(),
        move(ghost, x, y, target) {
            const endX = (x - base.left) / k;
            const endY = (y - base.top) / k;
            const bend = Math.min(90, Math.abs(startY - endY) * 0.3);
            const side = endX > base.width / (2 * k) ? -1 : 1;
            path.setAttribute('d', `M${startX},${startY} Q${(startX + endX) / 2 + side * bend},${endY - bend} ${endX},${endY}`);
            // 影牌放在指针内侧下方。锁定敌人后优先落在整块立绘下缘之外。
            const gx = x + side * (rect.width * 0.62 + 12 * k);
            const top = Math.max(y + 16 * k, target?.bottom || 0);
            const gy = Math.min(base.top + base.height - rect.height * 0.42, top + rect.height * 0.55);
            ghost.style.translate = `${Math.round((gx - cx) / k)}px ${Math.round((gy - cy) / k)}px`;
        },
    };
}
