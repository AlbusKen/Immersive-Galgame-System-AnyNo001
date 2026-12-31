// 影牌和路径共用舞台局部坐标；命中测试仍用指针的视口坐标。
export function createAimArc(doc, stage, base, rect, k, still) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('class', `igs-combat-aim${still ? '' : ' is-flowing'}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.appendChild(path);
    stage.appendChild(svg);
    // 与起拖时写入影牌的 left、top 和尺寸保持相同的像素取整。
    const width = Math.round(rect.width / k);
    const height = Math.round(rect.height / k);
    const cx = Math.round((rect.left - base.left) / k) + width / 2;
    const cy = Math.round((rect.top - base.top) / k) + height / 2;
    return {
        remove: () => svg.remove(),
        move(ghost, x, y, target) {
            const endX = (x - base.left) / k;
            const endY = (y - base.top) / k;
            const side = endX > base.width / (2 * k) ? -1 : 1;
            // 影牌放在指针内侧下方。锁定敌人后优先落在整块立绘下缘之外。
            const gx = endX + side * (width * 0.62 + 12);
            const top = Math.max(endY + 16, ((target?.bottom || 0) - base.top) / k);
            const gy = Math.min(base.height / k - height * 0.42, top + height * 0.55);
            const tx = Math.round(gx - cx);
            const ty = Math.round(gy - cy);
            ghost.style.translate = `${tx}px ${ty}px`;
            // 朝向指针的侧边中点同时作为缩放中心，锁定和解除时弧线也贴住牌边。
            ghost.style.transformOrigin = side < 0 ? '100% 50%' : '0% 50%';
            const startX = cx + tx - side * width / 2;
            const startY = cy + ty;
            // 沿向量先横向离开牌边；两轴的控制点均在起终点之间，不穿牌也不回折。
            const qx = startX + (endX - startX) * 0.85;
            const qy = startY + (endY - startY) * 0.35;
            path.setAttribute('d', `M${startX},${startY} Q${qx},${qy} ${endX},${endY}`);
        },
    };
}
