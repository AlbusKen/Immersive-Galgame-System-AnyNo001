// 营地 3D 立体纵深视角、动态光照跟随与体积余烬/浮尘粒子渲染器（纯 GPU 3D 变换 + 轻量 Canvas2D，零 SVG，零第三方重型依赖）。
// - 为 2.5D/3D 据点沙盘提供流畅的鼠标驱动 3D 摄像机视差倾斜（perspective + rotateX/rotateY）与建筑 Z 轴立起纵深；
// - 叠加 60fps 轻量级体积余烬火星与冷调废土浮尘 Canvas2D 粒子层（随清晨/正午/黄昏/深夜自动切换光效氛围）；
// - 为 3D 卡片（成员档案、目的地卡、建筑卡、立绘展台）提供实时金属高光追踪（--igs-mx / --igs-my）与柔和 3D 倾斜反馈；
// - 面板关闭或页面不可见时自动休眠，零后台性能消耗；在无 Canvas/rAF 的 JSDOM 测试环境中安全空跑。

const MAX_EMBERS = 22;
const MAX_DUST = 34;

function createParticles(width, height, timePhase) {
    const embers = [];
    const dust = [];
    const mist = [];
    const w = Math.max(320, width || 900);
    const h = Math.max(200, height || 520);
    const emberCount = timePhase === 'night' ? MAX_EMBERS : (timePhase === 'dusk' ? 16 : 12);

    for (let i = 0; i < emberCount; i += 1) {
        embers.push({
            x: w * (0.42 + Math.random() * 0.16),
            y: h * (0.40 + Math.random() * 0.18),
            vx: (Math.random() - 0.42) * 0.25,
            vy: -(0.24 + Math.random() * 0.56),
            r: 0.9 + Math.random() * 1.7,
            life: Math.random(),
            speed: 0.0028 + Math.random() * 0.0048,
            hue: Math.random() > 0.35 ? 36 : 22,
        });
    }
    for (let i = 0; i < MAX_DUST; i += 1) {
        dust.push({
            x: Math.random() * w,
            y: Math.random() * h,
            vx: 0.14 + Math.random() * 0.22,
            vy: 0.12 + Math.random() * 0.24,
            r: 0.8 + Math.random() * 1.6,
            alpha: 0.08 + Math.random() * 0.22,
            phase: Math.random() * Math.PI * 2,
        });
    }
    for (let i = 0; i < 6; i += 1) {
        mist.push({
            x: (i / 6) * w,
            y: h * (0.14 + (i % 3) * 0.30),
            rx: w * (0.20 + (i % 2) * 0.12),
            ry: h * (0.12 + (i % 3) * 0.05),
            vx: 0.08 + (i % 3) * 0.05,
            alpha: 0.032 + (i % 2) * 0.02,
            phase: i * 1.1,
        });
    }
    return { embers, dust, mist };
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
    let viewMode = 'oil';
    let frameClock = 0;
    let targetRx = 1.4;
    let targetRy = 0;
    let currentRx = 1.4;
    let currentRy = 0;
    let camera3dEnabled = false;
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
            // 已按助手要求移除无用微视差倾斜，保持平稳锐利画幅；专注 60fps 四段日光/雾气/余烬/煤油灯动态氛围
            isoStage.style.setProperty('--igs-cam-rx', '0deg');
            isoStage.style.setProperty('--igs-cam-ry', '0deg');

            if (canvas && ctx) {
                syncCanvasSize();
                const w = canvas.width;
                const h = canvas.height;
                if (w > 0 && h > 0) {
                    if (!particles) particles = createParticles(w, h, timePhase);
                    ctx.clearRect(0, 0, w, h);
                    frameClock += 0.016;

                    if (viewMode === 'desk') {
                        // 方案 3 营长指挥桌：左上角黄铜煤油灯自然呼吸暖光 + 灯晕浮尘
                        const flicker = 0.88 + 0.08 * Math.sin(frameClock * 2.7) + 0.04 * Math.sin(frameClock * 7.3);
                        const lampGrad = ctx.createRadialGradient(w * 0.12, h * 0.14, w * 0.02, w * 0.14, h * 0.18, w * 0.54);
                        lampGrad.addColorStop(0, `rgba(255, 198, 108, ${(0.16 * flicker).toFixed(3)})`);
                        lampGrad.addColorStop(0.45, `rgba(235, 152, 68, ${(0.07 * flicker).toFixed(3)})`);
                        lampGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
                        ctx.fillStyle = lampGrad;
                        ctx.fillRect(0, 0, w, h);

                        for (const d of particles.dust) {
                            d.x += d.vx * 0.42;
                            d.y += d.vy * 0.25;
                            d.phase += 0.015;
                            if (d.x > w + 8) d.x = -8;
                            if (d.y > h + 8) d.y = -8;
                            // 仅在煤油灯照射范围内柔和闪现暖金尘埃
                            const distLamp = Math.hypot((d.x - w * 0.18) / w, (d.y - h * 0.22) / h);
                            const lampMask = Math.max(0, 1 - distLamp * 1.45);
                            const a = d.alpha * lampMask * (0.55 + 0.45 * Math.sin(d.phase));
                            if (a <= 0.012) continue;
                            ctx.beginPath();
                            ctx.arc(d.x, d.y, d.r * 0.9, 0, Math.PI * 2);
                            ctx.fillStyle = `rgba(255, 222, 160, ${a.toFixed(3)})`;
                            ctx.fill();
                        }
                    } else {
                        // 方案 1 油画刮刀实景：四段连续日光（清晨金曦/正午天光/黄昏残阳/深宵普鲁士蓝）+ 雾气 + 火塘余烬
                        if (timePhase === 'morning' || timePhase === 'noon' || timePhase === 'dusk') {
                            const isDusk = timePhase === 'dusk';
                            const isMorning = timePhase === 'morning';
                            const sx = isDusk ? w * 0.14 : (isMorning ? w * 0.86 : w * 0.56);
                            const sy = isDusk ? h * 0.18 : (isMorning ? h * 0.14 : h * 0.04);
                            const sunCol = isDusk
                                ? '242, 132, 62'
                                : (isMorning ? '248, 206, 138' : '226, 236, 246');
                            const sunStrength = isDusk ? 0.22 : (isMorning ? 0.18 : 0.13);
                            const sunGrad = ctx.createRadialGradient(sx, sy, w * 0.02, sx, sy, w * 0.72);
                            sunGrad.addColorStop(0, `rgba(${sunCol}, ${sunStrength.toFixed(3)})`);
                            sunGrad.addColorStop(0.55, `rgba(${sunCol}, ${(sunStrength * 0.32).toFixed(3)})`);
                            sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
                            ctx.fillStyle = sunGrad;
                            ctx.fillRect(0, 0, w, h);

                            // 斜向日光光束（微弱漂移呼吸，不抢油画笔触）
                            ctx.save();
                            const beamAlpha = (isDusk ? 0.065 : (isMorning ? 0.055 : 0.035)) * (0.85 + 0.15 * Math.sin(frameClock * 0.9));
                            ctx.fillStyle = `rgba(${sunCol}, ${beamAlpha.toFixed(3)})`;
                            for (let b = 0; b < 3; b += 1) {
                                const bx = isDusk ? w * (0.04 + b * 0.24) : w * (0.94 - b * 0.24);
                                const slant = isDusk ? w * 0.34 : (isMorning ? -w * 0.34 : -w * 0.10);
                                ctx.beginPath();
                                ctx.moveTo(bx, 0);
                                ctx.lineTo(bx + w * 0.11, 0);
                                ctx.lineTo(bx + w * 0.11 + slant, h);
                                ctx.lineTo(bx + slant, h);
                                ctx.closePath();
                                ctx.fill();
                            }
                            ctx.restore();
                        }

                        for (const m of particles.mist || []) {
                            m.x += m.vx;
                            m.phase += 0.008;
                            if (m.x - m.rx > w) m.x = -m.rx;
                            const ma = m.alpha * (0.7 + 0.3 * Math.sin(m.phase));
                            const mg = ctx.createRadialGradient(m.x, m.y, 10, m.x, m.y, m.rx);
                            const mCol = timePhase === 'night' ? '110, 148, 198' : '156, 184, 206';
                            mg.addColorStop(0, `rgba(${mCol}, ${ma.toFixed(3)})`);
                            mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
                            ctx.fillStyle = mg;
                            ctx.beginPath();
                            ctx.ellipse(m.x, m.y, m.rx, m.ry, 0, 0, Math.PI * 2);
                            ctx.fill();
                        }

                        const isKilnYard = (isoStage.getAttribute('data-zone-id') || 'kiln_yard') === 'kiln_yard';
                        // 中央火塘真实呼吸暖光晕（仅在旧砖窑内院存在火塘时渲染，农牧坡/荒原口/废车场绝不凭空冒火）
                        if (isKilnYard) {
                            const fireFlicker = 0.86 + 0.09 * Math.sin(frameClock * 4.2) + 0.05 * Math.sin(frameClock * 11.1);
                            const hearthAlpha = (timePhase === 'night' ? 0.20 : 0.12) * fireFlicker;
                            const hg = ctx.createRadialGradient(w * 0.495, h * 0.505, w * 0.01, w * 0.495, h * 0.505, w * 0.22);
                            hg.addColorStop(0, `rgba(255, 166, 62, ${hearthAlpha.toFixed(3)})`);
                            hg.addColorStop(0.55, `rgba(220, 106, 36, ${(hearthAlpha * 0.38).toFixed(3)})`);
                            hg.addColorStop(1, 'rgba(0, 0, 0, 0)');
                            ctx.fillStyle = hg;
                            ctx.fillRect(0, 0, w, h);
                        }

                        // 斜飘废土灰雪与浮尘
                        const dustColor = timePhase === 'night'
                            ? '168, 205, 245'
                            : (timePhase === 'dusk' ? '248, 204, 152' : '212, 224, 236');
                        for (const d of particles.dust) {
                            d.x += d.vx;
                            d.y += d.vy;
                            d.phase += 0.02;
                            if (d.x > w + 8) d.x = -8;
                            if (d.y > h + 8) d.y = -8;
                            const a = d.alpha * (0.6 + 0.4 * Math.sin(d.phase));
                            ctx.beginPath();
                            ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
                            ctx.fillStyle = `rgba(${dustColor}, ${a.toFixed(3)})`;
                            ctx.fill();
                        }

                        // 中央火塘上升火星余烬（仅限内院火塘）
                        if (isKilnYard) {
                            for (const e of particles.embers) {
                                e.life += e.speed;
                                e.x += e.vx + Math.sin(e.life * 8) * 0.22;
                                e.y += e.vy;
                                if (e.life >= 1 || e.y < h * 0.14) {
                                    e.life = 0;
                                    e.x = w * (0.45 + Math.random() * 0.09);
                                    e.y = h * (0.46 + Math.random() * 0.10);
                                    e.vx = (Math.random() - 0.44) * 0.28;
                                    e.vy = -(0.28 + Math.random() * 0.56);
                                }
                                const fade = Math.sin(e.life * Math.PI);
                                const alpha = Math.max(0, Math.min(1, fade * (timePhase === 'night' ? 0.92 : 0.72)));
                                if (alpha <= 0.02) continue;
                                ctx.beginPath();
                                ctx.arc(e.x, e.y, e.r * (0.7 + 0.4 * fade), 0, Math.PI * 2);
                                ctx.fillStyle = `hsla(${e.hue}, 96%, 64%, ${alpha.toFixed(3)})`;
                                ctx.fill();
                                ctx.beginPath();
                                ctx.arc(e.x, e.y, e.r * 2.5, 0, Math.PI * 2);
                                ctx.fillStyle = `hsla(${e.hue}, 95%, 54%, ${(alpha * 0.22).toFixed(3)})`;
                                ctx.fill();
                            }
                        }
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
        // 1. 克制优雅的画布微视差（不晃晕、有实体画幅景深感）
        if (mapPane && isoStage && camera3dEnabled && mapPane.contains(ev.target)) {
            const rect = mapPane.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                const nx = ((ev.clientX - rect.left) / rect.width) - 0.5;
                const ny = ((ev.clientY - rect.top) / rect.height) - 0.5;
                const scale = viewMode === 'desk' ? 0.42 : 0.65;
                targetRy = Math.max(-3.0, Math.min(3.0, nx * 4.4 * scale));
                targetRx = Math.max(0.2, Math.min(4.0, (1.6 - ny * 3.0) * scale));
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
        viewMode = isoStage?.getAttribute?.('data-view-mode') || 'oil';
        targetRx = viewMode === 'desk' ? 0.6 : 1.4;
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
