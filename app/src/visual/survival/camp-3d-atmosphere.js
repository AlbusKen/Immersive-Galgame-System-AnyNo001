// 营地 3D 立体纵深视角、动态光照跟随与体积余烬/浮尘粒子渲染器（纯 GPU 3D 变换 + 轻量 Canvas2D，零 SVG，零第三方重型依赖）。
// - 为 2.5D/3D 据点沙盘提供流畅的鼠标驱动 3D 摄像机视差倾斜（perspective + rotateX/rotateY）与建筑 Z 轴立起纵深；
// - 叠加 60fps 轻量级体积余烬火星与冷调废土浮尘 Canvas2D 粒子层（随清晨/正午/黄昏/深夜自动切换光效氛围）；
// - 为 3D 卡片（成员档案、目的地卡、建筑卡、立绘展台）提供实时金属高光追踪（--igs-mx / --igs-my）与柔和 3D 倾斜反馈；
// - 面板关闭或页面不可见时自动休眠，零后台性能消耗；在无 Canvas/rAF 的 JSDOM 测试环境中安全空跑。

const MAX_EMBERS = 24;
const MAX_DUST = 28;

function createParticles(width, height, timePhase) {
    const embers = [];
    const dust = [];
    const w = Math.max(320, width || 900);
    const h = Math.max(200, height || 520);
    const emberCount = timePhase === 'night' ? MAX_EMBERS : (timePhase === 'dusk' ? 18 : 12);

    for (let i = 0; i < emberCount; i += 1) {
        embers.push({
            x: w * (0.28 + Math.random() * 0.44),
            y: h * (0.32 + Math.random() * 0.56),
            vx: (Math.random() - 0.42) * 0.28,
            vy: -(0.28 + Math.random() * 0.62),
            r: 1.0 + Math.random() * 1.9,
            life: Math.random(),
            speed: 0.003 + Math.random() * 0.0055,
            hue: Math.random() > 0.35 ? 36 : 22,
        });
    }
    for (let i = 0; i < MAX_DUST; i += 1) {
        dust.push({
            x: Math.random() * w,
            y: Math.random() * h,
            vx: (Math.random() - 0.35) * 0.18,
            vy: (Math.random() - 0.5) * 0.1,
            r: 0.9 + Math.random() * 1.8,
            alpha: 0.08 + Math.random() * 0.22,
            phase: Math.random() * Math.PI * 2,
        });
    }
    return { embers, dust };
}

export function createCamp3dController({ global = globalThis.window || globalThis } = {}) {
    let mountedRoot = null;
    let mapPane = null;
    let isoStage = null;
    let canvas = null;
    let ctx = null;
    let rafId = null;
    let particles = null;
    let timePhase = 'morning';
    let targetRx = 3.2;
    let targetRy = 0;
    let currentRx = 3.2;
    let currentRy = 0;
    let camera3dEnabled = true;
    let destroyed = false;

    const rAF = typeof global?.requestAnimationFrame === 'function'
        ? (fn) => global.requestAnimationFrame(fn)
        : null;
    const cAF = typeof global?.cancelAnimationFrame === 'function'
        ? (id) => global.cancelAnimationFrame(id)
        : null;

    function syncCanvasSize() {
        if (!canvas || !isoStage) return;
        const rect = typeof isoStage.getBoundingClientRect === 'function'
            ? isoStage.getBoundingClientRect()
            : { width: 0, height: 0 };
        const w = Math.round(rect.width || 0);
        const h = Math.round(rect.height || 0);
        if (w < 40 || h < 40) return;
        const dpr = Math.min(1.5, Number(global?.devicePixelRatio) || 1);
        const tw = Math.round(w * dpr);
        const th = Math.round(h * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
            canvas.width = tw;
            canvas.height = th;
            particles = createParticles(tw, th, timePhase);
        }
    }

    function tick() {
        if (destroyed || !mountedRoot) {
            rafId = null;
            return;
        }
        const hidden = Boolean(global?.document?.hidden);
        if (!hidden && isoStage) {
            // 丝滑阻尼插值 3D 摄像机倾角
            const desiredRx = camera3dEnabled ? targetRx : 0;
            const desiredRy = camera3dEnabled ? targetRy : 0;
            currentRx += (desiredRx - currentRx) * 0.085;
            currentRy += (desiredRy - currentRy) * 0.085;
            isoStage.style.setProperty('--igs-cam-rx', `${currentRx.toFixed(3)}deg`);
            isoStage.style.setProperty('--igs-cam-ry', `${currentRy.toFixed(3)}deg`);

            if (canvas && ctx) {
                syncCanvasSize();
                const w = canvas.width;
                const h = canvas.height;
                if (w > 0 && h > 0) {
                    if (!particles) particles = createParticles(w, h, timePhase);
                    ctx.clearRect(0, 0, w, h);

                    // 1. 柔和废土浮尘（捕捉冷调天光）
                    const dustColor = timePhase === 'night'
                        ? '148, 197, 255'
                        : (timePhase === 'dusk' ? '253, 186, 116' : '203, 213, 225');
                    for (const d of particles.dust) {
                        d.x += d.vx;
                        d.y += d.vy;
                        d.phase += 0.018;
                        if (d.x < -8) d.x = w + 8;
                        if (d.x > w + 8) d.x = -8;
                        if (d.y < -8) d.y = h + 8;
                        if (d.y > h + 8) d.y = -8;
                        const a = d.alpha * (0.65 + 0.35 * Math.sin(d.phase));
                        ctx.beginPath();
                        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
                        ctx.fillStyle = `rgba(${dustColor}, ${a.toFixed(3)})`;
                        ctx.fill();
                    }

                    // 2. 中央营火体积火星余烬（带温暖泛光）
                    for (const e of particles.embers) {
                        e.life += e.speed;
                        e.x += e.vx + Math.sin(e.life * 8) * 0.22;
                        e.y += e.vy;
                        if (e.life >= 1 || e.y < h * 0.08) {
                            e.life = 0;
                            e.x = w * (0.43 + Math.random() * 0.14);
                            e.y = h * (0.45 + Math.random() * 0.18);
                            e.vx = (Math.random() - 0.44) * 0.32;
                            e.vy = -(0.35 + Math.random() * 0.65);
                        }
                        const fade = Math.sin(e.life * Math.PI);
                        const alpha = Math.max(0, Math.min(1, fade * (timePhase === 'night' ? 0.92 : 0.72)));
                        if (alpha <= 0.02) continue;
                        ctx.beginPath();
                        ctx.arc(e.x, e.y, e.r * (0.7 + 0.4 * fade), 0, Math.PI * 2);
                        ctx.fillStyle = `hsla(${e.hue}, 96%, 64%, ${alpha.toFixed(3)})`;
                        ctx.fill();
                        ctx.beginPath();
                        ctx.arc(e.x, e.y, e.r * 2.6, 0, Math.PI * 2);
                        ctx.fillStyle = `hsla(${e.hue}, 95%, 54%, ${(alpha * 0.24).toFixed(3)})`;
                        ctx.fill();
                    }
                }
            }
        }
        if (rAF && mountedRoot && !destroyed) {
            rafId = rAF(tick);
        }
    }

    function handlePointerMove(ev) {
        if (!mountedRoot || destroyed) return;
        // 1. 沙盘 3D 摄像机柔和视差
        if (mapPane && isoStage && camera3dEnabled && mapPane.contains(ev.target)) {
            const rect = mapPane.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                const nx = ((ev.clientX - rect.left) / rect.width) - 0.5;  // -0.5..0.5
                const ny = ((ev.clientY - rect.top) / rect.height) - 0.5;
                targetRy = Math.max(-5.2, Math.min(5.2, nx * 8.4));
                targetRx = Math.max(0.8, Math.min(8.2, 4.2 - ny * 5.8));
            }
        }
        // 2. 金属 3D 卡片高光与微倾追踪
        const card = ev.target?.closest?.('.igs-camp-surv-card, .igs-camp-dest-card, .igs-camp-build-card');
        if (card) {
            const r = card.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
                const px = ((ev.clientX - r.left) / r.width) * 100;
                const py = ((ev.clientY - r.top) / r.height) * 100;
                card.style.setProperty('--igs-mx', `${px.toFixed(1)}%`);
                card.style.setProperty('--igs-my', `${py.toFixed(1)}%`);
            }
        }
    }

    function handlePointerLeave() {
        targetRx = 3.6;
        targetRy = 0;
    }

    function attach(rootEl) {
        detach();
        if (destroyed || !rootEl) return;
        mountedRoot = rootEl;
        mapPane = rootEl.querySelector('.igs-camp-map-pane');
        isoStage = rootEl.querySelector('[data-camp-ring-stage]');
        timePhase = isoStage?.getAttribute?.('data-time-phase') || 'morning';
        targetRx = 3.6;
        targetRy = 0;

        const ownerDoc = isoStage?.ownerDocument || rootEl?.ownerDocument || global?.document || null;
        if (isoStage && ownerDoc && typeof ownerDoc.createElement === 'function') {
            canvas = isoStage.querySelector('canvas.igs-iso-fx-canvas');
            if (!canvas) {
                canvas = ownerDoc.createElement('canvas');
                canvas.className = 'igs-iso-fx-canvas';
                canvas.width = 960;
                canvas.height = 540;
                canvas.setAttribute('aria-hidden', 'true');
                isoStage.appendChild(canvas);
            }
            const win = ownerDoc.defaultView || global;
            const isJsdom = /jsdom/i.test(String(win?.navigator?.userAgent || global?.navigator?.userAgent || ''));
            try {
                ctx = !isJsdom && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
            } catch {
                ctx = null;
            }
            if (ctx) syncCanvasSize();
        }

        mountedRoot.addEventListener('pointermove', handlePointerMove, { passive: true });
        if (mapPane) mapPane.addEventListener('pointerleave', handlePointerLeave, { passive: true });
        if (rAF && isoStage && rafId == null) {
            rafId = rAF(tick);
        }
    }

    function detach() {
        if (rafId != null && cAF) {
            cAF(rafId);
        }
        rafId = null;
        if (mountedRoot) {
            mountedRoot.removeEventListener('pointermove', handlePointerMove);
        }
        if (mapPane) {
            mapPane.removeEventListener('pointerleave', handlePointerLeave);
        }
        mountedRoot = null;
        mapPane = null;
        isoStage = null;
        canvas = null;
        ctx = null;
        particles = null;
    }

    function setCamera3d(enabled) {
        camera3dEnabled = Boolean(enabled);
        if (isoStage) {
            isoStage.setAttribute('data-cam-3d', camera3dEnabled ? '1' : '0');
            if (!camera3dEnabled) {
                isoStage.style.setProperty('--igs-cam-rx', '0deg');
                isoStage.style.setProperty('--igs-cam-ry', '0deg');
            }
        }
        return camera3dEnabled;
    }

    function destroy() {
        destroyed = true;
        detach();
    }

    return {
        attach,
        detach,
        setCamera3d,
        isCamera3d: () => camera3dEnabled,
        destroy,
    };
}
