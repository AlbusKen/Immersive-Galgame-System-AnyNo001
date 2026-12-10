// 独立二次元手游式 6 步营地聚光灯新手引导模块（零耦合 camp-panel.js，可独立挂载与测试）。

export const CAMP_GUIDE_STORAGE_KEY = 'igs_survival_camp_guide_done_v1';

export const CAMP_GUIDE_REWARD_GIFT = Object.freeze({
    food: 2,
    water: 2,
});

export const CAMP_ONBOARDING_STEPS = Object.freeze([
    Object.freeze({
        id: 'hearth',
        tab: 'camp',
        selector: '[data-lot-id="lot-core"], .igs-camp-resources',
        badge: 'STEP 01 · 营地火种',
        title: '守住火塘与底栏命脉',
        speech: '中央火塘是整座营地的心脏，底栏实时展示口粮、净水、木材、废料与燃料存量。开局手头紧也别慌——木材见底时，随时点开中央火塘，就能无消耗拆捡周边柴火与废铁渡过燃眉之急。',
        tip: '急缺木材或废料？点击中央火塘即可无消耗应急拆捡柴铁。',
        ctaLabel: '下一步',
    }),
    Object.freeze({
        id: 'build',
        tab: 'camp',
        selector: 'button[data-camp-tab-mode="desk"], [data-lot-id="lot-1a"], [data-lot-id="lot-1b"], .igs-camp-map-stage',
        badge: 'STEP 02 · 基础产线',
        title: '点「建设」切入图纸立项',
        speech: '点击顶栏「建设」即可进入布防图纸规划空地！优先立项集水井、菜圃或拆柴工棚，只要点击建造，营地会自动调派空闲同伴上岗开工，稳步产出补给。',
        ctaLabel: '下一步',
    }),
    Object.freeze({
        id: 'explore',
        tab: 'camp',
        selector: 'button.igs-camp-tab[data-tab="expedition"]',
        badge: 'STEP 03 · 废土远征',
        title: '前期务必主动外出探索！',
        speech: '千万别只守着营地种田！尽早派队外出探索废土，不仅能搜刮稀缺额外资源、更快结识新同伴入伙，每推进一分探索度，AI 还会顺着你们的足迹逐步解锁全新特色废土区域与高回报据点！',
        tip: '前期外出探索 = 额外补给 + 更快结识同伴 + 累积探索度由 AI 解锁全新特色区域。',
        ctaLabel: '下一步',
    }),
    Object.freeze({
        id: 'defense',
        tab: 'camp',
        selector: '.igs-threat-strip, button[data-drawer="threat"], button[data-camp-action="open-desk-threat"], button[data-drawer="defense"]',
        badge: 'STEP 04 · 预警布防',
        title: '提前侦查威胁与修筑工事',
        speech: '废土上不会一直风平浪静。盯紧顶部的威胁预警条，或打开战备防务抽屉提前派出侦查、加固围墙与哨塔——把防线备在敌潮抵近之前，才不会被打得措手不及。',
        tip: '提前侦查可看清来袭倒计时与兵力对比，从容构筑工事。',
        ctaLabel: '下一步',
    }),
    Object.freeze({
        id: 'systems',
        tab: 'camp',
        selector: 'button[data-drawer="tech"], button.igs-camp-tab[data-tab="members"]',
        badge: 'STEP 05 · 科技与排班',
        title: '攀升科技树与照料同伴心智',
        speech: '站稳脚跟后，通过底栏科技树解锁更高效设施与纪元突破；在成员页开启常规排班后，疲惫的同伴会自动轮换调休并在恢复后返岗，同时留意他们的五维心智与生理需求，别让士气滑坡。',
        tip: '常规排班支持自动调休返岗，常看五维心智需求可避免同伴崩溃。',
        ctaLabel: '下一步',
    }),
    Object.freeze({
        id: 'advance',
        tab: 'camp',
        selector: 'button[data-camp-action="clock-advance"][data-reason="结束今日"]',
        badge: 'STEP 06 · 批阅归档',
        title: '结束今日并批阅黎明简报',
        speech: '今天的一切部署妥当后，按下「结束今日」即可推进至次日并批阅黎明简报。这份启程行囊先收好——盖下你的印鉴，我们在废土正式启航！',
        tip: '完成引导即刻发放启程行囊：口粮 +2、净水 +2。',
        ctaLabel: '签收 · 领取启程行囊',
        stampTone: 'gold',
        isFinal: true,
    }),
]);

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function resolveStorage(explicitStorage) {
    if (explicitStorage && typeof explicitStorage.getItem === 'function' && typeof explicitStorage.setItem === 'function') {
        return explicitStorage;
    }
    try {
        if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
            return globalThis.localStorage;
        }
    } catch {
        // ignore storage access restrictions
    }
    return null;
}

function readPersistedState(storage) {
    if (!storage) return null;
    try {
        const raw = storage.getItem(CAMP_GUIDE_STORAGE_KEY);
        if (!raw) return null;
        const trimmed = String(raw).trim();
        if (!trimmed) return null;
        if (trimmed === '1' || trimmed === 'true' || trimmed === 'done') {
            return { status: 'completed', version: 1 };
        }
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && parsed.status) {
            return parsed;
        }
        return { status: 'completed', version: 1 };
    } catch {
        return null;
    }
}

function writePersistedState(storage, payload) {
    if (!storage) return false;
    try {
        storage.setItem(CAMP_GUIDE_STORAGE_KEY, JSON.stringify({
            version: 1,
            updatedAt: Date.now(),
            ...payload,
        }));
        return true;
    } catch {
        return false;
    }
}

function resolveSpeakerFromContext(rawCtx) {
    const ctx = rawCtx && typeof rawCtx === 'object' ? rawCtx : {};
    const list = Array.isArray(ctx.companions) && ctx.companions.length
        ? ctx.companions
        : (Array.isArray(ctx.survivors) ? ctx.survivors : []);

    const firstCompanion = ctx.companion && typeof ctx.companion === 'object'
        ? ctx.companion
        : list.find((item) => item && !item.isProtagonist && !item.isPlayer && item.role !== 'protagonist' && item.id !== 'protagonist')
            || null;

    const protagonist = ctx.protagonist && typeof ctx.protagonist === 'object'
        ? ctx.protagonist
        : list.find((item) => item && (item.isProtagonist || item.isPlayer || item.role === 'protagonist' || item.id === 'protagonist'))
            || null;

    const pickPortrait = (entry) => {
        if (!entry || typeof entry !== 'object') return '';
        return String(entry.portraitUrl || entry.avatarUrl || entry.portrait || entry.image || '').trim();
    };

    const name = String(
        ctx.speakerName
        || firstCompanion?.name
        || protagonist?.name
        || '同行者',
    ).trim() || '同行者';

    const role = String(
        ctx.speakerRole
        || firstCompanion?.title
        || firstCompanion?.roleLabel
        || (firstCompanion ? '营地同伴' : (protagonist ? '营地领袖' : '营地向导')),
    ).trim() || '营地向导';

    const portraitUrl = String(
        ctx.portraitUrl
        || pickPortrait(firstCompanion)
        || pickPortrait(protagonist)
        || '',
    ).trim();

    return { name, role, portraitUrl };
}

function findAnchorElement(rootEl, selectorList) {
    if (!rootEl || !selectorList) return null;
    const selectors = String(selectorList)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const doc = rootEl.ownerDocument || null;
    let firstExistingWithoutRect = null;

    for (const sel of selectors) {
        let el = null;
        try {
            if (typeof rootEl.querySelector === 'function') {
                el = rootEl.querySelector(sel);
            }
            if (!el && doc && typeof doc.querySelector === 'function') {
                el = doc.querySelector(sel);
            }
        } catch {
            el = null;
        }
        if (!el) continue;

        if (typeof el.getBoundingClientRect === 'function') {
            const rect = el.getBoundingClientRect();
            if (rect && rect.width > 0 && rect.height > 0) {
                return { el, rect };
            }
            continue;
        }
        if (!firstExistingWithoutRect) {
            firstExistingWithoutRect = el;
        }
    }

    if (firstExistingWithoutRect) {
        return { el: firstExistingWithoutRect, rect: null };
    }
    return null;
}

function getActionFromTarget(target) {
    if (!target) return null;
    if (typeof target.closest === 'function') {
        const hit = target.closest('[data-guide-action]');
        if (hit) return hit;
    }
    if (typeof target.getAttribute === 'function' && target.getAttribute('data-guide-action')) {
        return target;
    }
    if (target.dataset && target.dataset.guideAction) {
        return target;
    }
    return null;
}

function clamp(val, min, max) {
    if (max < min) return min;
    return Math.min(Math.max(val, min), max);
}

export function createCampOnboardingGuide({
    rootEl,
    storage,
    getGuideContext,
    onSwitchTab,
    onComplete,
    onDismiss,
    steps = CAMP_ONBOARDING_STEPS,
    stampDelayMs,
} = {}) {
    const resolvedSteps = Array.isArray(steps) && steps.length ? steps : CAMP_ONBOARDING_STEPS;
    const resolvedStorage = resolveStorage(storage);

    let active = false;
    let finishing = false;
    let stepIndex = 0;
    let currentScopeKey = '';
    let fallbackMode = true;
    let currentSpeaker = { name: '同行者', role: '营地向导', portraitUrl: '' };
    let overlayEl = null;
    let finishTimer = null;
    let boundWin = null;

    const getWindow = () => {
        if (rootEl?.ownerDocument?.defaultView) return rootEl.ownerDocument.defaultView;
        if (typeof globalThis !== 'undefined' && globalThis.window) return globalThis.window;
        return null;
    };

    const getDocument = () => {
        if (rootEl?.ownerDocument) return rootEl.ownerDocument;
        if (typeof globalThis !== 'undefined' && globalThis.document) return globalThis.document;
        return null;
    };

    const clearPendingTimer = () => {
        if (finishTimer !== null) {
            clearTimeout(finishTimer);
            finishTimer = null;
        }
    };

    const handleResize = () => {
        if (!active) return;
        reposition();
    };

    const handleKeydown = (ev) => {
        if (!active || finishing) return;
        if (ev?.key === 'Escape') {
            ev.preventDefault?.();
            skip();
        }
    };

    const handleOverlayClick = (ev) => {
        if (!active || finishing) return;
        const actionEl = getActionFromTarget(ev?.target);
        if (!actionEl) return;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const action = typeof actionEl.getAttribute === 'function'
            ? actionEl.getAttribute('data-guide-action')
            : actionEl.dataset?.guideAction;
        if (action === 'next') {
            next();
        } else if (action === 'prev') {
            prev();
        } else if (action === 'skip') {
            skip();
        } else if (action === 'complete') {
            triggerCompleteFromClick(actionEl);
        }
    };

    const detachListeners = () => {
        if (overlayEl && typeof overlayEl.removeEventListener === 'function') {
            overlayEl.removeEventListener('click', handleOverlayClick);
        }
        if (boundWin && typeof boundWin.removeEventListener === 'function') {
            boundWin.removeEventListener('resize', handleResize);
            boundWin.removeEventListener('keydown', handleKeydown);
        }
        boundWin = null;
    };

    const teardownDom = () => {
        clearPendingTimer();
        detachListeners();
        if (overlayEl) {
            if (typeof overlayEl.remove === 'function') {
                overlayEl.remove();
            } else if (overlayEl.parentNode && typeof overlayEl.parentNode.removeChild === 'function') {
                overlayEl.parentNode.removeChild(overlayEl);
            }
        }
        overlayEl = null;
        active = false;
        finishing = false;
    };

    const ensureOverlay = () => {
        if (overlayEl) return overlayEl;
        const doc = getDocument();
        if (!rootEl || !doc || typeof doc.createElement !== 'function') return null;

        const el = doc.createElement('div');
        el.className = 'igs-guide-root';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-label', '营地新手引导');
        el.setAttribute('data-guide-root', '1');

        if (typeof el.addEventListener === 'function') {
            el.addEventListener('click', handleOverlayClick);
        }

        if (typeof rootEl.appendChild === 'function') {
            rootEl.appendChild(el);
        }

        const win = getWindow();
        if (win && typeof win.addEventListener === 'function') {
            win.addEventListener('resize', handleResize);
            win.addEventListener('keydown', handleKeydown);
            boundWin = win;
        }

        overlayEl = el;
        return overlayEl;
    };

    const buildDialogMarkup = (step, index, speaker, isFallback) => {
        const total = resolvedSteps.length;
        const isFirst = index <= 0;
        const isFinal = Boolean(step.isFinal) || index >= total - 1;
        const monogram = escapeHtml(speaker.name.slice(0, 1) || '向');

        const portraitHtml = speaker.portraitUrl
            ? `<img src="${escapeHtml(speaker.portraitUrl)}" alt="${escapeHtml(speaker.name)}" decoding="async" />`
            : `<div class="igs-guide-portrait-fallback" aria-hidden="true">${monogram}</div>`;

        const dotsHtml = resolvedSteps
            .map((item, i) => {
                const activeAttr = i === index ? ' data-active="1"' : '';
                const doneAttr = i < index ? ' data-done="1"' : '';
                return `<span class="igs-guide-dot" data-guide-dot="${i}"${activeAttr}${doneAttr} title="${escapeHtml(item.title)}"></span>`;
            })
            .join('');

        const prevBtnHtml = !isFirst
            ? '<button type="button" class="igs-camp-btn" data-guide-action="prev">上一步</button>'
            : '';

        const primaryBtnHtml = isFinal
            ? `<button type="button" class="igs-report-stamp-btn" data-guide-action="complete" data-stamp-tone="${escapeHtml(step.stampTone || 'gold')}">
                 <span class="igs-stamp-main">${escapeHtml(step.ctaLabel || '签收 · 领取启程行囊')}</span>${step.stampSubLabel ? `\n                 <span class="igs-stamp-sub">${escapeHtml(step.stampSubLabel)}</span>` : ''}
               </button>`
            : `<button type="button" class="igs-camp-btn" data-primary="1" data-guide-action="next">${escapeHtml(step.ctaLabel || '下一步')}</button>`;

        return `
          <div class="igs-guide-spotlight" data-guide-spotlight="1" data-fallback="${isFallback ? '1' : '0'}"></div>
          <div class="igs-guide-dialog igs-report-frosted" data-guide-dialog="1" data-step-id="${escapeHtml(step.id)}" data-centered="${isFallback ? '1' : '0'}">
            <div class="igs-guide-portrait">
              ${portraitHtml}
              <div class="igs-guide-nameplate">
                <strong>${escapeHtml(speaker.name)}</strong>
                <span>${escapeHtml(speaker.role)}</span>
              </div>
            </div>
            <div class="igs-guide-body">
              <div class="igs-guide-head">
                <span class="igs-guide-step-tag">${escapeHtml(step.badge || `STEP 0${index + 1}`)} · ${index + 1}/${total}</span>
                <button type="button" class="igs-guide-skip-btn" data-guide-action="skip">跳过引导</button>
              </div>
              <h4 class="igs-guide-title">${escapeHtml(step.title)}</h4>
              <p class="igs-guide-text">${escapeHtml(step.speech)}</p>
              <div class="igs-guide-footer">
                <div class="igs-guide-progress" aria-label="引导进度">${dotsHtml}</div>
                <div class="igs-guide-actions">
                  ${prevBtnHtml}
                  ${primaryBtnHtml}
                </div>
              </div>
            </div>
          </div>
        `.trim();
    };

    const reposition = () => {
        if (!active || !overlayEl) return;
        const step = resolvedSteps[stepIndex];
        if (!step) return;

        const anchor = findAnchorElement(rootEl, step.selector);
        const hasMeasurableRect = Boolean(anchor && anchor.rect && anchor.rect.width > 0 && anchor.rect.height > 0);
        fallbackMode = !hasMeasurableRect;

        overlayEl.setAttribute('data-fallback', fallbackMode ? '1' : '0');
        overlayEl.setAttribute('data-step-id', String(step.id || ''));
        overlayEl.setAttribute('data-step-index', String(stepIndex));

        const spotlightEl = typeof overlayEl.querySelector === 'function'
            ? overlayEl.querySelector('[data-guide-spotlight]')
            : null;
        const dialogEl = typeof overlayEl.querySelector === 'function'
            ? overlayEl.querySelector('[data-guide-dialog]')
            : null;

        if (spotlightEl) {
            spotlightEl.setAttribute('data-fallback', fallbackMode ? '1' : '0');
        }
        if (dialogEl) {
            dialogEl.setAttribute('data-centered', fallbackMode ? '1' : '0');
        }

        if (!hasMeasurableRect || !spotlightEl || !dialogEl) {
            if (dialogEl?.style) {
                dialogEl.style.top = '';
                dialogEl.style.left = '';
            }
            return;
        }

        const win = getWindow();
        const rootRect = typeof rootEl?.getBoundingClientRect === 'function'
            ? rootEl.getBoundingClientRect()
            : { left: 0, top: 0, width: win?.innerWidth || 1280, height: win?.innerHeight || 720 };

        const containerW = rootRect.width || win?.innerWidth || 1280;
        const containerH = rootRect.height || win?.innerHeight || 720;
        const pad = 8;

        const spotLeft = clamp(anchor.rect.left - rootRect.left - pad, 6, Math.max(6, containerW - 24));
        const spotTop = clamp(anchor.rect.top - rootRect.top - pad, 6, Math.max(6, containerH - 24));
        const spotWidth = Math.min(anchor.rect.width + pad * 2, Math.max(24, containerW - spotLeft - 6));
        const spotHeight = Math.min(anchor.rect.height + pad * 2, Math.max(24, containerH - spotTop - 6));

        if (spotlightEl.style) {
            spotlightEl.style.left = `${Math.round(spotLeft)}px`;
            spotlightEl.style.top = `${Math.round(spotTop)}px`;
            spotlightEl.style.width = `${Math.round(spotWidth)}px`;
            spotlightEl.style.height = `${Math.round(spotHeight)}px`;
        }

        const dialogRect = typeof dialogEl.getBoundingClientRect === 'function'
            ? dialogEl.getBoundingClientRect()
            : null;
        const dialogW = Math.min(dialogRect?.width || 560, Math.max(260, containerW - 28));
        const dialogH = dialogRect?.height || 236;
        const margin = 14;
        const gap = 14;

        const anchorCenterX = spotLeft + spotWidth / 2;
        const dialogLeft = clamp(anchorCenterX - dialogW / 2, margin, Math.max(margin, containerW - dialogW - margin));

        const spaceBelow = containerH - (spotTop + spotHeight) - margin;
        const spaceAbove = spotTop - margin;
        let dialogTop;
        if (spaceBelow >= dialogH + gap || spaceBelow >= spaceAbove) {
            dialogTop = clamp(spotTop + spotHeight + gap, margin, Math.max(margin, containerH - dialogH - margin));
        } else {
            dialogTop = clamp(spotTop - dialogH - gap, margin, Math.max(margin, containerH - dialogH - margin));
        }

        if (dialogEl.style) {
            dialogEl.style.left = `${Math.round(dialogLeft)}px`;
            dialogEl.style.top = `${Math.round(dialogTop)}px`;
        }
    };

    const renderCurrentStep = () => {
        const step = resolvedSteps[stepIndex];
        if (!step) return false;

        if (step.tab && typeof onSwitchTab === 'function') {
            try {
                onSwitchTab(step.tab, step);
            } catch {
                // tab switch errors must not block the onboarding guide
            }
        }

        let rawCtx = null;
        if (typeof getGuideContext === 'function') {
            try {
                rawCtx = getGuideContext(step, stepIndex);
            } catch {
                rawCtx = null;
            }
        }
        currentSpeaker = resolveSpeakerFromContext(rawCtx);

        const el = ensureOverlay();
        const anchor = findAnchorElement(rootEl, step.selector);
        fallbackMode = !(anchor && anchor.rect && anchor.rect.width > 0 && anchor.rect.height > 0);

        if (el) {
            el.setAttribute('data-fallback', fallbackMode ? '1' : '0');
            el.setAttribute('data-step-id', String(step.id || ''));
            el.setAttribute('data-step-index', String(stepIndex));
            el.innerHTML = buildDialogMarkup(step, stepIndex, currentSpeaker, fallbackMode);
            reposition();
        }
        return true;
    };

    const finalizeComplete = () => {
        if (!active && finishing) return false;
        const step = resolvedSteps[stepIndex] || resolvedSteps[resolvedSteps.length - 1];
        const scopeKey = currentScopeKey;
        const rewardGift = { food: CAMP_GUIDE_REWARD_GIFT.food, water: CAMP_GUIDE_REWARD_GIFT.water };

        writePersistedState(resolvedStorage, {
            status: 'completed',
            scopeKey,
            rewardGranted: true,
        });

        teardownDom();

        if (typeof onComplete === 'function') {
            onComplete({
                rewardGift,
                scopeKey,
                stepId: step?.id || 'advance',
            });
        }
        return true;
    };

    const triggerCompleteFromClick = (stampBtn) => {
        if (!active || finishing) return false;
        const win = getWindow();
        const defaultDelay = win && typeof win.requestAnimationFrame === 'function' ? 280 : 0;
        const delay = typeof stampDelayMs === 'number' ? Math.max(0, stampDelayMs) : defaultDelay;

        if (delay <= 0) {
            return finalizeComplete();
        }

        finishing = true;
        if (stampBtn?.classList?.add) {
            stampBtn.classList.add('is-stamping');
        }
        const dialogEl = typeof overlayEl?.querySelector === 'function'
            ? overlayEl.querySelector('[data-guide-dialog]')
            : null;
        if (dialogEl?.classList?.add) {
            dialogEl.classList.add('is-stamp-shaking');
        }

        clearPendingTimer();
        finishTimer = setTimeout(() => {
            finishTimer = null;
            if (dialogEl?.classList?.add) {
                dialogEl.classList.add('igs-report-closing');
            }
            finalizeComplete();
        }, delay);
        return true;
    };

    const shouldAutoStart = (scopeKey = '') => {
        void scopeKey;
        const persisted = readPersistedState(resolvedStorage);
        return !persisted;
    };

    const start = ({ force = false, scopeKey = '', stepIndex: initialIndex = 0 } = {}) => {
        if (!force && !shouldAutoStart(scopeKey)) {
            return false;
        }
        clearPendingTimer();
        finishing = false;
        currentScopeKey = String(scopeKey || '');
        stepIndex = clamp(Number.isFinite(initialIndex) ? Math.floor(initialIndex) : 0, 0, resolvedSteps.length - 1);
        active = true;
        renderCurrentStep();
        return true;
    };

    const goTo = (index) => {
        if (!active || finishing) return false;
        const nextIdx = clamp(Math.floor(Number(index) || 0), 0, resolvedSteps.length - 1);
        stepIndex = nextIdx;
        renderCurrentStep();
        return true;
    };

    const next = () => {
        if (!active || finishing) return false;
        if (stepIndex >= resolvedSteps.length - 1) {
            return complete();
        }
        stepIndex += 1;
        renderCurrentStep();
        return true;
    };

    const prev = () => {
        if (!active || finishing) return false;
        if (stepIndex <= 0) return false;
        stepIndex -= 1;
        renderCurrentStep();
        return true;
    };

    const skip = () => {
        if (!active) return false;
        const step = resolvedSteps[stepIndex] || null;
        const skippedIndex = stepIndex;
        const scopeKey = currentScopeKey;

        writePersistedState(resolvedStorage, {
            status: 'skipped',
            scopeKey,
            skippedAtStep: step?.id || '',
            rewardGranted: false,
        });

        teardownDom();

        if (typeof onDismiss === 'function') {
            onDismiss({
                reason: 'skip',
                scopeKey,
                stepId: step?.id || '',
                stepIndex: skippedIndex,
            });
        }
        return true;
    };

    const complete = () => {
        if (!active) return false;
        clearPendingTimer();
        return finalizeComplete();
    };

    const destroy = () => {
        teardownDom();
    };

    const isActive = () => active;

    const getCurrentStep = () => (active ? resolvedSteps[stepIndex] || null : null);

    const getState = () => ({
        active,
        stepIndex,
        totalSteps: resolvedSteps.length,
        step: active ? (resolvedSteps[stepIndex] || null) : null,
        fallbackMode,
        speaker: { ...currentSpeaker },
    });

    return {
        shouldAutoStart,
        start,
        goTo,
        next,
        prev,
        skip,
        complete,
        reposition,
        destroy,
        isActive,
        getCurrentStep,
        getState,
    };
}
