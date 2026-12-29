// 幸存者立绘捏脸与外观定制面板（计划第 14 节 / v3 多脸型与女性胸型配套）：
// 支持按层重抽、切换多脸型/女性胸型素体与服装/发型/配饰、一键套用脸型推荐配套、调整配色 tint、实时预览，
// 确认后生成 recipe-edit op 写入本地 draftsStore（纯程序即时生效）。

import { BASE_TEMPLATE_META, groupBasesByRig } from '../../survival/sprite/kits.js';
import {
    DEFAULT_SKIN_PALETTE, skinToneName,
    checkPartConstraints, filterPartsForGender, filterPartsForRig, normalizeSpriteGender,
    resolvePartGender, resolvePartRig, rollRecipe, sanitizeRecipeGender, validateRecipeConstraints,
} from '../../survival/sprite/recipe.js';
import { getPbrPedestalUrl, getUiMetalTexUrl, shelterCrestImg } from './camp-panel-icons.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';

export const SPRITE_EDITOR_STYLE_ID = 'igs-survival-sprite-editor-style';
export const SPRITE_EDITOR_ROOT_ID = 'igs-survival-sprite-editor';

const SE_METAL_TEX = getUiMetalTexUrl();
const SE_PEDESTAL_BG = getPbrPedestalUrl();

const EDITOR_CSS = `
#${SPRITE_EDITOR_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483090;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(6, 6, 5, 0.86);
  backdrop-filter: blur(8px);
  box-sizing: border-box;
  font-family: ${IGS_UI_FONT_SANS};
  color: #eeeae0;
  text-shadow: none;
}
#${SPRITE_EDITOR_ROOT_ID}[data-open="1"] { display: flex; }
#${SPRITE_EDITOR_ROOT_ID} * { box-sizing: border-box; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-shell {
  width: min(900px, 100%);
  max-height: calc(100dvh - 28px);
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(238, 234, 224, 0.32);
  border-radius: 0;
  background:
    linear-gradient(180deg, rgba(16, 15, 14, 0.94), rgba(10, 10, 9, 0.98)),
    url("${SE_METAL_TEX}") repeat;
  background-blend-mode: overlay;
  background-size: auto, 240px 240px;
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.92);
  overflow: hidden;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid rgba(238, 234, 224, 0.16);
  background: #0a0a09;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-title-row { display: flex; align-items: center; gap: 10px; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-crest { width: 28px; height: 28px; object-fit: contain; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-title {
  margin: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 17px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: #f5f1e8;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-body {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 16px;
  padding: 16px;
  overflow-y: auto;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-preview-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border: 1px solid rgba(238, 234, 224, 0.16);
  background: #0a0a09;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-preview-stage {
  width: 100%;
  aspect-ratio: 3 / 4;
  border: 1px solid rgba(238, 234, 224, 0.24);
  background:
    radial-gradient(ellipse 65% 32% at 50% 88%, rgba(200, 99, 54, 0.24), transparent 72%),
    linear-gradient(180deg, rgba(10, 10, 9, 0.14), rgba(10, 10, 9, 0.36)),
    url("${SE_PEDESTAL_BG}") center bottom / cover no-repeat;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: hidden;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-preview-img {
  width: 96%;
  height: 92%;
  margin-bottom: 10px;
  object-fit: contain;
  object-position: center bottom;
  filter: drop-shadow(0 12px 20px rgba(0, 0, 0, 0.82));
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-controls { display: flex; flex-direction: column; gap: 9px; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-layer-row {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border: 1px solid rgba(238, 234, 224, 0.16);
  border-left: 2px solid rgba(238, 234, 224, 0.26);
  background: rgba(18, 17, 15, 0.82);
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-layer-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600; color: #eeeae0; letter-spacing: 0.06em; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-select {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid rgba(238, 234, 224, 0.26);
  border-radius: 0;
  background: #090908;
  color: #eeeae0;
  font-size: 12.5px;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-select:focus { outline: none; border-color: #eeeae0; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatches { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatch {
  width: 22px;
  height: 22px;
  border-radius: 0;
  border: 1.5px solid #090908;
  box-shadow: 0 0 0 1px rgba(238, 234, 224, 0.28);
  cursor: pointer;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-swatch[data-active="1"] { border-color: #eeeae0; box-shadow: 0 0 0 2px #c86336; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn {
  height: 30px;
  padding: 0 12px;
  border: 1px solid rgba(238, 234, 224, 0.3);
  border-radius: 0;
  background: rgba(238, 234, 224, 0.05);
  color: #eeeae0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn:hover { border-color: #eeeae0; background: rgba(238, 234, 224, 0.14); }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn[data-primary="1"] {
  border-color: #eeeae0;
  border-left: 3px solid #c86336;
  background: #eeeae0;
  color: #11110f;
  font-weight: 700;
}
#${SPRITE_EDITOR_ROOT_ID} .igs-se-btn[data-primary="1"]:hover { background: #ffffff; }
#${SPRITE_EDITOR_ROOT_ID} .igs-se-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 11px 18px;
  border-top: 1px solid rgba(238, 234, 224, 0.16);
  background: #0a0a09;
}
@media (max-width: 680px) {
  #${SPRITE_EDITOR_ROOT_ID} { padding: 0; }
  #${SPRITE_EDITOR_ROOT_ID} .igs-se-shell { width: 100%; max-height: 100dvh; height: 100%; border: 0; }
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

export function resolveSpriteEditorTitleName(name, id) {
    const cleanName = String(name || '').trim();
    if (cleanName && cleanName.toLowerCase() !== 'lead') return cleanName;
    const cleanId = String(id || '').trim();
    if (!cleanId || cleanId.toLowerCase() === 'lead') return '主角';
    return cleanId;
}

export function createSpriteEditorPanel({
    global = globalThis.window || globalThis,
    spriteProvider = null,
    spriteKits = null,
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
    let importOpen = false;
    let importUrl = '';
    let importStatus = '';
    let rollCounter = 0;
    let previewSeq = 0;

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
            root.addEventListener('input', handleInput);
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function isPartAllowedInEditor(layerId, part) {
        if (!currentKit || !draftRecipe || !part || layerId === 'base') return true;
        const layerMap = new Map((currentKit.layers || []).map((l) => [l.id, l]));
        const others = { ...(draftRecipe.picks || {}) };
        delete others[layerId];
        return checkPartConstraints(layerId, part, others, layerMap).ok;
    }

    function sanitizeEditorPicks(picks) {
        if (!currentKit || !picks) return picks;
        const next = { ...picks };
        const layerMap = new Map((currentKit.layers || []).map((l) => [l.id, l]));
        const baseMeta = resolveBaseMetaForId(next.base);
        for (const layer of currentKit.layers || []) {
            if (layer.id === 'base' || layer.hiddenInUi) continue;
            const pid = next[layer.id];
            if (!pid) continue;
            const part = layer.parts?.find((p) => p.id === pid);
            const others = { ...next };
            delete others[layer.id];
            if (!part || !checkPartConstraints(layer.id, part, others, layerMap).ok) {
                const rec = layer.id === 'outfit' ? baseMeta?.recommendedOutfits : (layer.id === 'hair' ? baseMeta?.recommendedHairs : []);
                const fallback = (rec || [])
                    .map((id) => layer.parts?.find((p) => p.id === id))
                    .find((p) => p && checkPartConstraints(layer.id, p, others, layerMap).ok)
                    || layer.parts?.find((p) => checkPartConstraints(layer.id, p, others, layerMap).ok);
                if (fallback && (layer.required || layer.id === 'outfit')) next[layer.id] = fallback.id;
                else delete next[layer.id];
            }
        }
        return next;
    }

    function resolveBaseMetaForId(partId) {
        const baseLayer = currentKit?.layers?.find((l) => l.id === 'base');
        const part = baseLayer?.parts?.find((p) => p.id === partId) || null;
        const pm = part?.meta && typeof part.meta === 'object' ? part.meta : null;
        const builtin = BASE_TEMPLATE_META[partId] || null;
        if (!part && !builtin) return null;
        return {
            id: partId,
            gender: resolvePartGender(part, 'base'),
            rig: resolvePartRig(part),
            shortLabel: pm?.shortLabel || builtin?.shortLabel || part?.label || partId,
            defaultHeight: pm?.defaultHeight || builtin?.defaultHeight || 'average',
            defaultBuild: pm?.defaultBuild || builtin?.defaultBuild || 'average',
            defaultBust: pm?.defaultBust || builtin?.defaultBust || '',
            recommendedHairs: pm?.recommended?.hair || builtin?.recommendedHairs || [],
            recommendedOutfits: pm?.recommended?.outfit || builtin?.recommendedOutfits || [],
        };
    }

    function showGear() {
        return currentKit.style?.composeMode !== 'pixel-locked'
            && currentKit.layers.some(l => l.id === 'gear' && Array.isArray(l.parts) && l.parts.length > 0);
    }

    async function refreshPreview() {
        if (!currentKit || !draftRecipe) return;
        if (!showGear()) delete draftRecipe.picks.gear;
        if (!spriteProvider) return;
        const request = ++previewSeq;
        const res = await spriteProvider.resolveAsync(currentSurvivorName || currentSurvivorId, '平和', {
            kitId: currentKit.kitId,
            recipe: draftRecipe,
            gender: draftRecipe.gender,
            ignoreManual: true,
        });
        if (request !== previewSeq) return;
        previewUrl = res?.url || currentKit.silhouetteUrl || '';
        render();
    }

    function render() {
        const el = ensureMounted();
        if (!el || !currentKit || !draftRecipe) return;
        const baseMeta = resolveBaseMetaForId(draftRecipe.picks?.base);
        const isFem = draftRecipe.gender === 'fem';
        const kits = spriteKits?.list?.() || spriteProvider?.listKits?.() || [];
        const isPixelLocked = currentKit.style?.composeMode === 'pixel-locked';
        const visibleLayers = currentKit.layers.filter(layer => !layer.hiddenInUi
            && (layer.id !== 'gear' || showGear())
            && !(isPixelLocked && layer.id === 'hair_back'));
        if (isPixelLocked) {
            const order = { base: 0, hair: 1, outfit: 2 };
            visibleLayers.sort((a, b) => (order[a.id] ?? 3) - (order[b.id] ?? 3));
        }
        function swatches(id, colors) {
            const activeColor = draftRecipe.palette?.[id] || '';
            const clearBtn = id === 'outfit' || id === 'skin'
                ? `<button type="button" class="igs-se-btn" style="height:22px;padding:0 6px;font-size:11px;" data-se-action="pick-color" data-layer-id="${id}" data-color="" data-active="${!activeColor ? '1' : '0'}">原色</button>`
                : '';
            return `<div class="igs-se-swatches">${id === 'skin' ? '<span>肤色</span>' : ''}${clearBtn}${colors.map((c) => (
                `<button type="button" class="igs-se-swatch" data-se-action="pick-color" data-layer-id="${escapeHtml(id)}" data-color="${escapeHtml(c)}" data-active="${c === activeColor ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(id === 'skin' ? skinToneName(c) || c : c)}"></button>`
            )).join('')}</div>`;
        }

        const skinColors = currentKit.palettes?.skin?.length ? currentKit.palettes.skin : DEFAULT_SKIN_PALETTE;
        const layerRows = visibleLayers.map((layer) => {
            const curPart = draftRecipe.picks?.[layer.id] || '';
            const emptyLabel = layer.id === 'outfit' ? '贴身背心' : '无';
            const options = parts => parts.map(p => {
                const allowed = isPartAllowedInEditor(layer.id, p);
                return `<option value="${escapeHtml(p.id)}" ${p.id === curPart ? 'selected' : ''} ${allowed ? '' : 'disabled'}>${escapeHtml(p.label)}${allowed ? '' : '（当前素体不可用）'}</option>`;
            }).join('');
            let opts = layer.required ? '' : `<option value="" ${!curPart ? 'selected' : ''}>${emptyLabel}</option>`;
            if (isPixelLocked && layer.id === 'base') {
                const bases = filterPartsForGender(layer.parts, draftRecipe.gender, layer.id);
                for (const { label, parts } of groupBasesByRig(bases)) {
                    opts += `<optgroup label="${escapeHtml(label)}">${options(parts)}</optgroup>`;
                }
            } else if (layer.id === 'base' || layer.id === 'portrait') {
                const male = filterPartsForGender(layer.parts, 'masc', layer.id);
                const female = filterPartsForGender(layer.parts, 'fem', layer.id);
                if (male.length) opts += `<optgroup label="男性素体">${options(male)}</optgroup>`;
                if (female.length) opts += `<optgroup label="女性素体">${options(female)}</optgroup>`;
                if (!male.length && !female.length && !draftRecipe.gender) opts += options(layer.parts);
            } else {
                opts += options(filterPartsForRig(filterPartsForGender(layer.parts, draftRecipe.gender, layer.id), baseMeta?.rig));
            }

            const swatchHtml = layer.tintable ? swatches(layer.id, currentKit.palettes?.[layer.paletteKey || layer.id] || []) : '';

            return `
              <div class="igs-se-layer-row">
                <div class="igs-se-layer-top">
                  <span>${isPixelLocked && layer.id === 'base' ? '五官 / 脸型' : escapeHtml(layer.label)}${layer.required ? ' *' : ''}</span>
                  <button type="button" class="igs-se-btn" data-se-action="reroll-layer" data-layer-id="${escapeHtml(layer.id)}">重抽</button>
                </div>
                <select class="igs-se-select" data-se-layer-select="${escapeHtml(layer.id)}">${opts}</select>
                ${swatchHtml}
                ${layer.id === 'base' ? swatches('skin', skinColors) : ''}
              </div>
            `;
        }).join('');

        const curH = draftRecipe.body?.height || 'average';
        const curB = draftRecipe.body?.build || 'average';
        const curBust = draftRecipe.body?.bust || baseMeta?.defaultBust || 'medium';
        const bodyRow = isPixelLocked ? '' : `
          <div class="igs-se-layer-row">
            <div class="igs-se-layer-top">
              <span>身高与体型${isFem ? ' · 胸型' : ''}</span>
              ${baseMeta ? `<button type="button" class="igs-se-btn" data-se-action="apply-face-pairing">套用推荐</button>` : ''}
            </div>
            <div style="display:grid;grid-template-columns:${isFem ? '1fr 1fr 1fr' : '1fr 1fr'};gap:6px;">
              <select class="igs-se-select" data-se-body-select="height">
                <option value="short" ${curH === 'short' ? 'selected' : ''}>身高：偏矮</option>
                <option value="average" ${curH === 'average' ? 'selected' : ''}>身高：中等</option>
                <option value="tall" ${curH === 'tall' ? 'selected' : ''}>身高：高挑</option>
              </select>
              <select class="igs-se-select" data-se-body-select="build">
                <option value="slim" ${curB === 'slim' ? 'selected' : ''}>体型：偏瘦</option>
                <option value="average" ${curB === 'average' ? 'selected' : ''}>体型：匀称</option>
                <option value="stocky" ${curB === 'stocky' ? 'selected' : ''}>体型：壮硕</option>
              </select>
              ${isFem ? `
                <select class="igs-se-select" data-se-body-select="bust">
                  <option value="flat" ${curBust === 'flat' ? 'selected' : ''}>胸型：平胸</option>
                  <option value="medium" ${curBust === 'medium' ? 'selected' : ''}>胸型：适中</option>
                  <option value="full" ${curBust === 'full' ? 'selected' : ''}>胸型：丰满</option>
                </select>
              ` : ''}
            </div>
          </div>
        `;

        el.innerHTML = `
          <div class="igs-se-shell">
            <div class="igs-se-head">
              <div class="igs-se-title-row">
                ${shelterCrestImg(28, 'igs-se-crest')}
                <h3 class="igs-se-title">立绘定制 · ${escapeHtml(resolveSpriteEditorTitleName(currentSurvivorName, currentSurvivorId))}</h3>
              </div>
              <button type="button" class="igs-se-btn" data-se-action="close">× 关闭</button>
            </div>
            <div class="igs-se-body">
              <div class="igs-se-preview-box">
                <div class="igs-se-preview-stage">
                  <img class="igs-se-preview-img" src="${escapeHtml(previewUrl || currentKit.silhouetteUrl || '')}" alt="">
                </div>
                ${baseMeta ? `<div style="font-size:12px;font-weight:600;color:#cbd5e1;text-align:center;">${escapeHtml(baseMeta.shortLabel)}</div>` : ''}
                <button type="button" class="igs-se-btn" style="width:100%;" data-se-action="reroll-all">随机外观</button>
              </div>
              <div class="igs-se-controls">
                ${kits.length > 1 ? `
                  <select class="igs-se-select" data-se-kit-select aria-label="立绘套件">
                    ${kits.map(k => `<option value="${escapeHtml(k.kitId)}" ${k.kitId === currentKit.kitId ? 'selected' : ''}>${escapeHtml(k.name || k.kitId)}</option>`).join('')}
                  </select>` : ''}
                ${bodyRow}${layerRows}
              </div>
            </div>
            <div class="igs-se-foot">
              <button type="button" class="igs-se-btn" data-se-action="close">取消</button>
              <button type="button" class="igs-se-btn" data-primary="1" data-se-action="save">保存外观</button>
            </div>
          </div>
        `;
    }

    function handleInput(event) {
        const inp = event.target?.closest?.('[data-se-import-input]');
        if (inp) importUrl = String(inp.value || '').trim();
    }

    async function switchKit(kitId) {
        const nextKit = spriteProvider?.getKit?.(kitId);
        if (!nextKit || nextKit.kitId !== kitId) return;
        currentKit = nextKit;
        draftRecipe = rollRecipe(currentKit, { gender: draftRecipe.gender, seed: `${currentSurvivorId}|kit|${kitId}` }).recipe;
        await refreshPreview();
    }

    async function handleChange(event) {
        const kitSel = event.target?.closest?.('[data-se-kit-select]');
        if (kitSel) {
            await switchKit(String(kitSel.value || '').trim());
            return;
        }
        const bodySel = event.target?.closest?.('[data-se-body-select]');
        if (bodySel && draftRecipe) {
            const key = bodySel.getAttribute('data-se-body-select');
            const val = String(bodySel.value || 'average').trim();
            draftRecipe = {
                ...draftRecipe,
                body: { height: 'average', build: 'average', ...(draftRecipe.body || {}), [key]: val },
            };
            await refreshPreview();
            return;
        }
        const select = event.target?.closest?.('[data-se-layer-select]');
        if (!select || !draftRecipe) return;
        const layerId = select.getAttribute('data-se-layer-select');
        const val = String(select.value || '').trim();
        if (val && layerId !== 'base' && currentKit) {
            const layerObj = currentKit.layers?.find((l) => l.id === layerId);
            const partObj = layerObj?.parts?.find((p) => p.id === val);
            if (partObj && !isPartAllowedInEditor(layerId, partObj)) {
                render();
                return;
            }
        }
        let gender = draftRecipe.gender;
        const nextPicks = { ...(draftRecipe.picks || {}) };
        if (val) nextPicks[layerId] = val;
        else delete nextPicks[layerId];

        let nextBody = draftRecipe.body ? { ...draftRecipe.body } : { height: 'average', build: 'average' };
        if (layerId === 'base' || layerId === 'portrait') {
            const selected = currentKit.layers.find(l => l.id === layerId)?.parts.find(p => p.id === val);
            const nextGender = normalizeSpriteGender(resolvePartGender(selected, layerId));
            if (currentKit.style?.composeMode === 'pixel-locked' && gender && nextGender !== gender) return render();
            gender = nextGender || gender;
            const nextMeta = resolveBaseMetaForId(val);
            if (nextMeta) {
                nextBody = {
                    height: nextMeta.defaultHeight,
                    build: nextMeta.defaultBuild,
                    ...(nextMeta.gender === 'fem' ? { bust: nextMeta.defaultBust || 'medium' } : {}),
                };
            }
            previewUrl = '';
        }
        draftRecipe = sanitizeRecipeGender(currentKit, { ...draftRecipe, picks: nextPicks, body: nextBody }, gender, { firstSafe: true });
        draftRecipe.picks = sanitizeEditorPicks(draftRecipe.picks);
        render();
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
        if (action === 'toggle-import') {
            importOpen = !importOpen;
            importStatus = '';
            render();
            return;
        }
        if (action === 'import-kit' && spriteKits) {
            if (!importUrl) {
                importStatus = '请先粘贴外部 sprite-kit.json URL';
                render();
                return;
            }
            importStatus = '正在加载并校验套件…';
            render();
            const res = await spriteKits.loadFromUrl(importUrl, { setActive: true, persist: true });
            if (res.ok && res.kit) {
                importStatus = `已载入：${res.kit.name}`;
                importOpen = false;
                await switchKit(res.kit.kitId);
            } else {
                importStatus = res.message || `加载失败：${res.reason || '校验错误'}`;
                render();
            }
            return;
        }
        if (action === 'apply-face-pairing' && draftRecipe) {
            const meta = resolveBaseMetaForId(draftRecipe.picks?.base);
            if (meta) {
                draftRecipe = sanitizeRecipeGender(currentKit, {
                    ...draftRecipe,
                    picks: {
                        ...(draftRecipe.picks || {}),
                        hair: meta.recommendedHairs?.[0] || draftRecipe.picks?.hair || 'short',
                        outfit: meta.recommendedOutfits?.[0] || draftRecipe.picks?.outfit || 'scout',
                    },
                    body: {
                        height: meta.defaultHeight,
                        build: meta.defaultBuild,
                        ...(meta.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
                    },
                }, draftRecipe.gender, { firstSafe: true });
                draftRecipe.picks = sanitizeEditorPicks(draftRecipe.picks);
                await refreshPreview();
            }
            return;
        }
        if (action === 'reroll-all' && currentKit) {
            rollCounter += 1;
            const rolled = rollRecipe(currentKit, { gender: draftRecipe.gender, seed: `${currentSurvivorId}|reroll|${rollCounter}` });
            if (rolled.ok) draftRecipe = rolled.recipe;
            await refreshPreview();
            return;
        }
        if (action === 'reroll-layer' && currentKit && draftRecipe) {
            const layerId = target.getAttribute('data-layer-id');
            rollCounter += 1;
            const overrides = { ...draftRecipe.picks, skin: draftRecipe.palette?.skin };
            delete overrides[layerId];
            const rolled = rollRecipe(currentKit, {
                gender: draftRecipe.gender,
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
            const color = target.getAttribute('data-color') || '';
            const nextPalette = { ...(draftRecipe.palette || {}) };
            if (color) nextPalette[layerId] = color;
            else delete nextPalette[layerId];
            draftRecipe = { ...draftRecipe, palette: nextPalette };
            await refreshPreview();
            return;
        }
        if (action === 'save') {
            await saveRecipeOp();
        }
    }

    async function saveRecipeOp() {
        if (!currentSurvivorId || !draftRecipe) return { ok: false, reason: 'no-recipe' };
        if (currentKit && !validateRecipeConstraints(currentKit, draftRecipe).ok) {
            draftRecipe = { ...draftRecipe, picks: sanitizeEditorPicks(draftRecipe.picks) };
        }
        if (!draftsStore || typeof draftsStore.enqueueOp !== 'function' || typeof getScope !== 'function') {
            return { ok: false, reason: 'drafts-unavailable' };
        }
        const scope = await getScope();
        if (!scope) return { ok: false, reason: 'scope-unavailable' };
        const cleanBody = draftRecipe.body ? {
            height: draftRecipe.body.height || 'average',
            build: draftRecipe.body.build || 'average',
            ...(draftRecipe.body.bust ? { bust: draftRecipe.body.bust } : {}),
        } : undefined;
        const op = {
            v: 1,
            op: 'recipe-edit',
            survivorId: currentSurvivorId,
            recipe: {
                kitId: draftRecipe.kitId,
                ...(draftRecipe.gender ? { gender: draftRecipe.gender } : {}),
                kitVersion: String(currentKit?.kitVersion || draftRecipe.kitVersion || '4.0.0'),
                seed: String(draftRecipe.seed || currentSurvivorId),
                picks: { ...(draftRecipe.picks || {}) },
                ...(draftRecipe.palette && Object.keys(draftRecipe.palette).length ? { palette: { ...draftRecipe.palette } } : {}),
                ...(cleanBody ? { body: cleanBody } : {}),
            },
        };
        const res = await draftsStore.enqueueOp(scope, op, { source: 'sprite-editor' });
        if (res.ok) close();
        return res;
    }

    async function open({ survivorId, survivorName = '', kitId = '', recipe = null, gender = null } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        currentSurvivorId = String(survivorId || 'lead');
        currentSurvivorName = String(survivorName || currentSurvivorId);
        const targetKitId = String(kitId || recipe?.kitId || spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || 'wasteland-v3');
        currentKit = spriteProvider?.getKit?.(targetKitId) || null;
        if (!currentKit) return { ok: false, reason: 'kit-not-found' };
        draftRecipe = recipe && recipe.picks
            ? sanitizeRecipeGender(currentKit, structuredClone(recipe), gender, { firstSafe: true })
            : rollRecipe(currentKit, { gender, seed: currentSurvivorId }).recipe;
        draftRecipe.picks = sanitizeEditorPicks(draftRecipe.picks);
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
            root.removeEventListener('input', handleInput);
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
