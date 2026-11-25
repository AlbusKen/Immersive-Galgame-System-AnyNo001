// 幸存者立绘捏脸与外观定制面板（计划第 14 节）：
// 支持按层重抽、切换部件、调整配色 tint、实时预览，确认后生成 recipe-edit op 写入本地 draftsStore（纯程序即时生效）。

import { rollRecipe } from '../../survival/sprite/recipe.js';
import { WASTELAND_HAZARD, wastelandRust, wastelandStripes } from '../igs-ui/dialog-theme-wasteland.js';

export const SPRITE_EDITOR_STYLE_ID = 'igs-survival-sprite-editor-style';
export const SPRITE_EDITOR_ROOT_ID = 'igs-survival-sprite-editor';

const EDITOR_CSS = `
#${SPRITE_EDITOR_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147482960;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: rgba(10, 9, 8, 0.8);
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #ece3cf;
}
#${SPRITE_EDITOR_ROOT_ID}[data-open="1"] { display: flex; }
#${SPRITE_EDITOR_ROOT_ID} * { box-sizing: border-box; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-shell {
  width: min(760px, 100%);
  max-height: calc(100dvh - 28px);
  display: flex;
  flex-direction: column;
  border: 2px solid #161411;
  border-radius: 3px;
  background: radial-gradient(ellipse 35% 45% at 100% 100%, ${wastelandRust('.28')}, transparent 70%), linear-gradient(180deg, #302c25, #1e1b17);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.72);
  overflow: hidden;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid #4a4236;
  background: rgba(18, 16, 13, 0.8);
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-title-row { display: flex; align-items: center; gap: 8px; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-hazard { width: 16px; height: 9px; background: ${wastelandStripes(4)}; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-title { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: 0.1em; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-body {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 14px;
  padding: 14px;
  overflow-y: auto;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-preview-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #171512;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-preview-img {
  width: 224px;
  height: 224px;
  object-fit: cover;
  border: 1.5px solid #4a4236;
  border-radius: 2px;
  background: #12100e;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-controls { display: flex; flex-direction: column; gap: 10px; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-layer-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #27231e;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-layer-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-select {
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #191713;
  color: #ece3cf;
  font-size: 12px;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatches { display: flex; flex-wrap: wrap; gap: 6px; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatch {
  width: 22px;
  height: 22px;
  border-radius: 2px;
  border: 1.5px solid #161411;
  cursor: pointer;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatch[data-active="1"] { border-color: ${WASTELAND_HAZARD}; box-shadow: 0 0 0 1px ${WASTELAND_HAZARD}; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn {
  height: 28px;
  padding: 0 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: #2b2721;
  color: #ece3cf;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn[data-primary="1"] {
  border-color: rgba(227, 174, 47, 0.72);
  background: rgba(150, 72, 30, 0.45);
  color: #ffe8b5;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid #4a4236;
  background: rgba(18, 16, 13, 0.85);
}
@media (max-width: 680px) {
  #${SPRITE_EDITOR_ROOT_ID} { padding: 0; }
  #${SPRITE_EDITOR_ROOT_ID} .igs-se-shell { width: 100%; max-height: 100dvh; height: 100%; border: 0; border-radius: 0; }
  #${SPRITE_EDITOR_ROOT_ID} .igs-se-body { grid-template-columns: 1fr; }
}
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function createSpriteEditorPanel({
    global = globalThis.window || globalThis,
    spriteProvider = null,
    draftsStore = null,
    getScope = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let currentSurvivorId = '';
    let currentSurvivorName = '';
    let currentKit = null;
    let draftRecipe = null;
    let previewUrl = '';
    let rollCounter = 0;

    function doc() {
        try { return global && global.document ? global.document : null; } catch { return null; }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(SPRITE_EDITOR_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = SPRITE_EDITOR_STYLE_ID;
            st.textContent = EDITOR_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = SPRITE_EDITOR_ROOT_ID;
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            root.addEventListener('change', handleChange);
            d.body.appendChild(root);
        }
        return root;
    }

    async function refreshPreview() {
        if (!spriteProvider || !currentKit || !draftRecipe) return;
        const res = await spriteProvider.resolveAsync(currentSurvivorName || currentSurvivorId, '平和', {
            kitId: currentKit.kitId,
            recipe: draftRecipe,
        });
        previewUrl = res?.url || currentKit.silhouetteUrl || '';
        render();
    }

    function render() {
        const el = ensureMounted();
        if (!el || !currentKit || !draftRecipe) return;
        const layerRows = currentKit.layers.map((layer) => {
            const curPart = draftRecipe.picks?.[layer.id] || '';
            const opts = [
                ...(layer.required ? [] : ['<option value="">（留空）</option>']),
                ...layer.parts.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === curPart ? 'selected' : ''}>${escapeHtml(p.label)}</option>`),
            ].join('');

            let swatchHtml = '';
            if (layer.tintable) {
                const colors = currentKit.palettes?.[layer.paletteKey || layer.id] || [];
                const activeColor = draftRecipe.palette?.[layer.id] || '';
                swatchHtml = `<div class="igs-se-swatches">${colors.map((c) => (
                    `<button type="button" class="igs-se-swatch" data-se-action="pick-color" data-layer-id="${escapeHtml(layer.id)}" data-color="${escapeHtml(c)}" data-active="${c === activeColor ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>`
                )).join('')}</div>`;
            }

            return `
              <div class="igs-se-layer-row">
                <div class="igs-se-layer-top">
                  <span>${escapeHtml(layer.label)}${layer.required ? ' *' : ''}</span>
                  <button type="button" class="igs-se-btn" data-se-action="reroll-layer" data-layer-id="${escapeHtml(layer.id)}">重抽本层</button>
                </div>
                <select class="igs-se-select" data-se-layer-select="${escapeHtml(layer.id)}">${opts}</select>
                ${swatchHtml}
              </div>
            `;
        }).join('');

        el.innerHTML = `
          <div class="igs-se-shell">
            <div class="igs-se-head">
              <div class="igs-se-title-row">
                <span class="igs-se-hazard"></span>
                <h3 class="igs-se-title">立绘定制 · ${escapeHtml(currentSurvivorName || currentSurvivorId)}</h3>
              </div>
              <button type="button" class="igs-se-btn" data-se-action="close">× 关闭</button>
            </div>
            <div class="igs-se-body">
              <div class="igs-se-preview-box">
                <img class="igs-se-preview-img" src="${escapeHtml(previewUrl || currentKit.silhouetteUrl || '')}" alt="">
                <button type="button" class="igs-se-btn" data-se-action="reroll-all">随机重抽外观</button>
              </div>
              <div class="igs-se-controls">${layerRows}</div>
            </div>
            <div class="igs-se-foot">
              <button type="button" class="igs-se-btn" data-se-action="close">取消</button>
              <button type="button" class="igs-se-btn" data-primary="1" data-se-action="save">保存配方草稿</button>
            </div>
          </div>
        `;
    }

    async function handleChange(event) {
        const select = event.target?.closest?.('[data-se-layer-select]');
        if (!select || !draftRecipe) return;
        const layerId = select.getAttribute('data-se-layer-select');
        const val = String(select.value || '').trim();
        const nextPicks = { ...(draftRecipe.picks || {}) };
        if (val) nextPicks[layerId] = val;
        else delete nextPicks[layerId];
        draftRecipe = { ...draftRecipe, picks: nextPicks };
        await refreshPreview();
    }

    async function handleClick(event) {
        const target = event.target?.closest?.('[data-se-action]');
        if (!target) {
            if (event.target === root) close();
            return;
        }
        const action = target.getAttribute('data-se-action');
        if (action === 'close') {
            close();
            return;
        }
        if (action === 'reroll-all' && currentKit) {
            rollCounter += 1;
            const rolled = rollRecipe(currentKit, { seed: `${currentSurvivorId}|reroll|${rollCounter}` });
            if (rolled.ok) draftRecipe = rolled.recipe;
            await refreshPreview();
            return;
        }
        if (action === 'reroll-layer' && currentKit && draftRecipe) {
            const layerId = target.getAttribute('data-layer-id');
            rollCounter += 1;
            const overrides = { ...(draftRecipe.picks || {}) };
            delete overrides[layerId];
            const rolled = rollRecipe(currentKit, {
                seed: `${currentSurvivorId}|layer|${layerId}|${rollCounter}`,
                overrides,
                paletteOverrides: draftRecipe.palette || {},
            });
            if (rolled.ok) draftRecipe = rolled.recipe;
            await refreshPreview();
            return;
        }
        if (action === 'pick-color' && draftRecipe) {
            const layerId = target.getAttribute('data-layer-id');
            const color = target.getAttribute('data-color');
            draftRecipe = {
                ...draftRecipe,
                palette: { ...(draftRecipe.palette || {}), [layerId]: color },
            };
            await refreshPreview();
            return;
        }
        if (action === 'save') {
            await saveRecipeOp();
        }
    }

    async function saveRecipeOp() {
        if (!currentSurvivorId || !draftRecipe) return { ok: false, reason: 'no-recipe' };
        if (!draftsStore || typeof draftsStore.enqueueOp !== 'function' || typeof getScope !== 'function') {
            return { ok: false, reason: 'drafts-unavailable' };
        }
        const scope = await getScope();
        if (!scope) return { ok: false, reason: 'scope-unavailable' };
        const op = {
            v: 1,
            op: 'recipe-edit',
            survivorId: currentSurvivorId,
            recipe: {
                kitId: draftRecipe.kitId,
                kitVersion: String(draftRecipe.kitVersion || '1.0.0'),
                seed: String(draftRecipe.seed || currentSurvivorId),
                picks: { ...(draftRecipe.picks || {}) },
                ...(draftRecipe.palette ? { palette: { ...draftRecipe.palette } } : {}),
            },
        };
        const res = await draftsStore.enqueueOp(scope, op, { source: 'sprite-editor' });
        if (res.ok) close();
        return res;
    }

    async function open({ survivorId, survivorName = '', kitId = 'wasteland-v1', recipe = null } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        currentSurvivorId = String(survivorId || 'lead');
        currentSurvivorName = String(survivorName || currentSurvivorId);
        currentKit = spriteProvider?.getKit?.(kitId) || null;
        if (!currentKit) return { ok: false, reason: 'kit-not-found' };
        draftRecipe = recipe && recipe.picks
            ? structuredClone(recipe)
            : rollRecipe(currentKit, { seed: currentSurvivorId }).recipe;
        isOpen = true;
        el.setAttribute('data-open', '1');
        await refreshPreview();
        return { ok: true, recipe: draftRecipe };
    }

    function close() {
        isOpen = false;
        if (root) root.setAttribute('data-open', '0');
        return { ok: true };
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('change', handleChange);
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        saveRecipeOp,
        getRecipe: () => (draftRecipe ? structuredClone(draftRecipe) : null),
        destroy,
    };
}
