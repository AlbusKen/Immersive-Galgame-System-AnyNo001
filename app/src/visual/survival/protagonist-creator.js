// 主角信息设定与实时多层立绘捏脸页面（0 SVG / v3 多脸型与女性身材胸型）：
// 点击开场白「开始求生」后进入；实时调用 spriteProvider.resolveAsync 缝合脸型/年纪/胸型素体 + 身高体型 + 服装 + 发型发色 + 配饰；
// 确认后提交 start (prologue: true, protagonist) 并直接跳转全屏 IGS 序章寻址流程。

import { BASE_TEMPLATE_META } from '../../survival/sprite/kits.js';
import { checkPartConstraints, rollRecipe, validateRecipeConstraints } from '../../survival/sprite/recipe.js';
import { describeOccupationStarterPreview } from '../../survival/survival-starter-deck.js';
import { describeEffects } from '../igs-ui/combat-card-art.js';
import { WASTELAND_HAZARD, wastelandRust, wastelandStripes } from '../igs-ui/dialog-theme-wasteland.js';

export const PROTAGONIST_CREATOR_STYLE_ID = 'igs-survival-protagonist-creator-style';
export const PROTAGONIST_CREATOR_ROOT_ID = 'igs-survival-protagonist-creator';

const OCCUPATIONS = Object.freeze([
    {
        id: '退役工兵',
        label: '退役工兵',
        perk: '力量/体质 +3 · 起手废铁 +4',
        desc: '擅长筑墙抢修与机械拆解，面对突袭沉稳可靠。',
        preset: { outfit: 'engineer', gear: 'goggles', hair: 'short' },
        femPreset: { outfit: 'tactical_vest', gear: 'goggles', hair: 'ponytail' },
    },
    {
        id: '战地医护',
        label: '战地医护',
        perk: '智力/感知 +3 · 起手药品 +2',
        desc: '熟悉创伤清创与药剂调配，能稳住伤员与营地士气。',
        preset: { outfit: 'medic', gear: 'glasses', hair: 'ponytail' },
        femPreset: { outfit: 'medic', gear: 'glasses', hair: 'bob' },
    },
    {
        id: '荒原斥候',
        label: '荒原斥候',
        perk: '敏捷 +3 · 起手口粮 +4',
        desc: '惯走旧国道与废墟暗巷，擅长寻址侦察与避险搜刮。',
        preset: { outfit: 'scout', gear: 'headset', hair: 'messy' },
        femPreset: { outfit: 'fitted_jacket', gear: 'headset', hair: 'ponytail' },
    },
    {
        id: '拾荒木工',
        label: '拾荒木工',
        perk: '力量/感知 +2 · 起手木材 +6',
        desc: '眼里全是能拆的门框与梁木，起家建营效率最高。',
        preset: { outfit: 'parka', gear: 'scarf', hair: 'short' },
        femPreset: { outfit: 'knit_sweater', gear: 'scarf', hair: 'long_wavy' },
    },
]);

const FEM_BASE_IDS = Object.freeze([
    'fem_petite_flat',
    'fem_young',
    'fem_curvy_round',
    'fem_mature_full',
    'fem_older',
]);

const MASC_BASE_IDS = Object.freeze([
    'youth_slim',
    'masc_young',
    'masc_broad',
    'masc_older',
]);

const HEIGHT_OPTIONS = Object.freeze([
    { id: 'short', label: '偏矮（~160cm）' },
    { id: 'average', label: '中等（~173cm）' },
    { id: 'tall', label: '高挑（~185cm）' },
]);

const BUILD_OPTIONS = Object.freeze([
    { id: 'slim', label: '偏瘦清癯' },
    { id: 'average', label: '匀称精干' },
    { id: 'stocky', label: '壮硕敦实' },
]);

const BUST_OPTIONS = Object.freeze([
    { id: 'flat', label: '纤细平胸' },
    { id: 'medium', label: '匀称适中' },
    { id: 'full', label: '丰满饱满' },
]);

const CREATOR_CSS = `
#${PROTAGONIST_CREATOR_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483070;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: radial-gradient(circle at 30% 20%, rgba(56, 46, 36, 0.96), rgba(14, 12, 10, 0.97));
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #ece3cf;
}
#${PROTAGONIST_CREATOR_ROOT_ID}[data-open="1"] { display: flex; }
#${PROTAGONIST_CREATOR_ROOT_ID} * { box-sizing: border-box; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell {
  width: min(1080px, 100%);
  max-height: calc(100dvh - 24px);
  display: flex;
  flex-direction: column;
  border: 2px solid #13110e;
  border-radius: 3px;
  background: radial-gradient(ellipse 35% 45% at 100% 100%, ${wastelandRust('.28')}, transparent 70%), linear-gradient(180deg, #302c25 0%, #201d18 100%);
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.78);
  overflow: hidden;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 16px;
  border-bottom: 1px solid #4a4236;
  background: rgba(16, 14, 11, 0.88);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-title-wrap { display: flex; align-items: center; gap: 10px; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-hazard { width: 20px; height: 10px; background: ${wastelandStripes(4)}; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-title { margin: 0; font-size: 16px; font-weight: 800; letter-spacing: 0.12em; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-step-tag {
  padding: 2px 9px;
  border: 1px solid rgba(227, 174, 47, 0.55);
  border-radius: 2px;
  background: rgba(150, 72, 30, 0.25);
  color: #f3d286;
  font-size: 11.5px;
  font-weight: 700;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 16px;
  padding: 16px;
  overflow-y: auto;
  flex: 1;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 5;
  border: 1.5px solid #4a4236;
  border-radius: 3px;
  background:
    radial-gradient(ellipse 75% 65% at 50% 35%, rgba(86, 72, 56, 0.52), rgba(18, 16, 13, 0.96) 75%),
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.025) 0 1px, transparent 1px 22px);
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-stage-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  right: 8px;
  display: flex;
  justify-content: space-between;
  gap: 6px;
  pointer-events: none;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-pill {
  padding: 2px 7px;
  border-radius: 2px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(14, 12, 10, 0.82);
  border: 1px solid rgba(181, 168, 143, 0.35);
  color: #e6dac2;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-meta {
  padding: 8px 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.72);
  font-size: 12px;
  line-height: 1.55;
  color: #cbbda3;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-preview-actions {
  display: flex;
  gap: 8px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-form-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-section {
  padding: 10px 12px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: rgba(28, 24, 20, 0.88);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-sec-title {
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: ${WASTELAND_HAZARD};
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-sub-label {
  font-size: 11px;
  color: #b5a88f;
  margin-top: 2px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-field-row {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 10px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: #b5a88f;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-input {
  height: 32px;
  padding: 0 9px;
  border: 1px solid #564c3e;
  border-radius: 2px;
  background: #161411;
  color: #f4ecdb;
  font-size: 13px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card {
  text-align: left;
  padding: 8px 10px;
  border: 1.5px solid #4a4236;
  border-radius: 2px;
  background: #221f1a;
  color: #ece3cf;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-card[data-active="1"] {
  border-color: ${WASTELAND_HAZARD};
  background: rgba(150, 72, 30, 0.28);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-name { font-size: 13px; font-weight: 700; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-perk { font-size: 11px; color: #f2cf84; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-desc { font-size: 11px; color: #b5a88f; line-height: 1.4; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-preview {
  margin-top: 2px;
  padding: 8px 10px;
  border: 1px solid #4a4236;
  border-radius: 2px;
  background: rgba(16, 14, 11, 0.72);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: #f2cf84;
  font-weight: 700;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-meta {
  font-size: 11px;
  color: #cbbda3;
  line-height: 1.45;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-cards {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card {
  padding: 2px 7px;
  border: 1px solid #564c3e;
  border-radius: 2px;
  background: rgba(38, 33, 27, 0.92);
  color: #ece3cf;
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="attack"] { border-color: rgba(217, 108, 72, 0.65); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="skill"] { border-color: rgba(114, 168, 212, 0.6); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-card[data-type="power"] { border-color: rgba(227, 174, 47, 0.65); }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-cost {
  color: #f3d286;
  font-weight: 800;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-deck-qty {
  color: #b5a88f;
  font-size: 10.5px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid #564c3e;
  border-radius: 2px;
  background: #231f1a;
  color: #e4d9c3;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-chip[data-active="1"] {
  border-color: ${WASTELAND_HAZARD};
  background: rgba(150, 72, 30, 0.44);
  color: #fff2cf;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatches {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch {
  width: 22px;
  height: 22px;
  border-radius: 2px;
  border: 1.5px solid #14120f;
  cursor: pointer;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-swatch[data-active="1"] {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 0 1.5px ${WASTELAND_HAZARD};
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn {
  height: 34px;
  padding: 0 14px;
  border: 1.5px solid #564c3e;
  border-radius: 2px;
  background: #2b2721;
  color: #ece3cf;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn[data-primary="1"] {
  border-color: rgba(227, 174, 47, 0.85);
  background: rgba(150, 72, 30, 0.62);
  color: #fff0cb;
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-btn:disabled { opacity: 0.45; cursor: not-allowed; }
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 11px 16px;
  border-top: 1px solid #4a4236;
  background: rgba(16, 14, 11, 0.9);
}
#${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-status { font-size: 12px; color: #c7baa0; }
@media (max-width: 780px) {
  #${PROTAGONIST_CREATOR_ROOT_ID} { padding: 0; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-shell { width: 100%; max-height: 100dvh; height: 100%; border: 0; border-radius: 0; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-body { grid-template-columns: 1fr; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-field-row { grid-template-columns: 1fr; }
  #${PROTAGONIST_CREATOR_ROOT_ID} .igs-pc-occ-grid { grid-template-columns: 1fr; }
}
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function createProtagonistCreatorPanel({
    global = globalThis.window || globalThis,
    spriteProvider = null,
    spriteKits = null,
    onConfirmStart = null,
} = {}) {
    let root = null;
    let isOpen = false;
    let destroyed = false;
    let submitting = false;
    let previewUrl = '';
    let previewSource = '';
    let previewWounds = false;
    let importPanelOpen = false;
    let importUrlDraft = '';
    let importStatus = '';
    let rollSeq = 0;

    const defaultKitId = spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || 'wasteland-v2';
    let form = {
        scenario: 'shelter',
        difficulty: 'standard',
        name: '林野',
        occupation: '退役工兵',
        bio: '灰烬历前在工程抢修队服役，习惯先看水源与承重墙。',
        kitId: defaultKitId,
        recipe: {
            kitId: defaultKitId,
            kitVersion: defaultKitId === 'wasteland-v2' ? '1.1.0' : '4.0.0',
            seed: 'protagonist-init',
            picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy', gear: 'goggles' },
            palette: { hair: '#231f20' },
            body: { height: 'average', build: 'average' },
        },
    };
    let statusMessage = '';

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        if (d.head && !d.getElementById(PROTAGONIST_CREATOR_STYLE_ID)) {
            const st = d.createElement('style');
            st.id = PROTAGONIST_CREATOR_STYLE_ID;
            st.textContent = CREATOR_CSS;
            d.head.appendChild(st);
        }
        if (!root) {
            root = d.createElement('div');
            root.id = PROTAGONIST_CREATOR_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', '主角信息设定与立绘捏脸');
            root.setAttribute('data-open', '0');
            root.addEventListener('click', handleClick);
            root.addEventListener('input', handleInput);
            root.addEventListener('change', handleChange);
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function getKit() {
        return spriteProvider?.getKit?.(form.kitId) || null;
    }

    function isPartAllowedInCreator(kit, picks, layerId, part) {
        if (!kit || !part) return true;
        if (layerId === 'base') return true;
        const layerMap = new Map((kit.layers || []).map((l) => [l.id, l]));
        const others = { ...(picks || {}) };
        delete others[layerId];
        return checkPartConstraints(layerId, part, others, layerMap).ok;
    }

    function sanitizeCreatorPicks(kit, picks) {
        if (!kit || !picks) return picks;
        const next = { ...picks };
        const layerMap = new Map((kit.layers || []).map((l) => [l.id, l]));
        const baseMeta = getCurrentBaseMeta();
        for (const layer of kit.layers || []) {
            if (layer.id === 'base' || layer.hiddenInUi) continue;
            const pid = next[layer.id];
            if (!pid) continue;
            const part = layer.parts?.find((p) => p.id === pid);
            const others = { ...next };
            delete others[layer.id];
            if (!part || !checkPartConstraints(layer.id, part, others, layerMap).ok) {
                const rec = layer.id === 'outfit' ? baseMeta.recommendedOutfits : (layer.id === 'hair' ? baseMeta.recommendedHairs : []);
                const fallbackRec = (rec || [])
                    .map((id) => layer.parts?.find((p) => p.id === id))
                    .find((p) => p && checkPartConstraints(layer.id, p, others, layerMap).ok);
                const fallbackAny = fallbackRec || layer.parts?.find((p) => checkPartConstraints(layer.id, p, others, layerMap).ok);
                if (fallbackAny && (layer.required || layer.id === 'outfit')) {
                    next[layer.id] = fallbackAny.id;
                } else {
                    delete next[layer.id];
                }
            }
        }
        return next;
    }

    function isChildBase(kit, basePartId) {
        const basePart = kit?.layers?.find((l) => l.id === 'base')?.parts?.find((p) => p.id === basePartId);
        return Boolean(basePart && Array.isArray(basePart.tags) && basePart.tags.includes('child'));
    }

    function resolveBaseMetaForPart(part) {
        if (!part) return BASE_TEMPLATE_META.masc_young;
        const pm = part.meta && typeof part.meta === 'object' ? part.meta : null;
        const builtin = BASE_TEMPLATE_META[part.id] || null;
        return {
            id: part.id,
            gender: pm?.gender || builtin?.gender || ((part.tags || []).includes('fem') ? 'fem' : 'masc'),
            shortLabel: pm?.shortLabel || builtin?.shortLabel || part.label || part.id,
            ageGroup: pm?.ageGroup || builtin?.ageGroup || part.label || '青年',
            faceShape: pm?.faceShape || builtin?.faceShape || '标准脸型',
            defaultHeight: pm?.defaultHeight || builtin?.defaultHeight || 'average',
            defaultBuild: pm?.defaultBuild || builtin?.defaultBuild || 'average',
            defaultBust: pm?.defaultBust || builtin?.defaultBust || ((pm?.gender || builtin?.gender) === 'fem' ? 'medium' : ''),
            recommendedHairs: pm?.recommended?.hair || builtin?.recommendedHairs || [],
            recommendedOutfits: pm?.recommended?.outfit || builtin?.recommendedOutfits || [],
        };
    }

    function getCurrentBaseMeta() {
        const kit = getKit();
        const baseLayer = kit?.layers?.find((l) => l.id === 'base');
        const part = baseLayer?.parts?.find((p) => p.id === form.recipe.picks.base) || baseLayer?.parts?.[0] || null;
        return resolveBaseMetaForPart(part);
    }

    async function refreshPreview() {
        const kit = getKit();
        if (!spriteProvider || !kit) return;
        const res = await spriteProvider.resolveAsync(form.name || '主角', '平和', {
            kitId: kit.kitId,
            recipe: form.recipe,
            wounds: previewWounds ? ['minor'] : [],
            ignoreManual: true,
        });
        previewUrl = res?.url || kit.silhouetteUrl || '';
        previewSource = res?.source || '';
        const img = root?.querySelector('[data-pc-preview-img]');
        if (img && previewUrl) img.src = previewUrl;
        const srcBadge = root?.querySelector('[data-pc-source-badge]');
        if (srcBadge) {
            const layersCount = Object.values(form.recipe.picks || {}).filter(Boolean).length + (previewWounds ? 1 : 0);
            srcBadge.textContent = `实时缝合 · ${layersCount} 层`;
        }
    }

    function buildAppearanceSummary() {
        const kit = getKit();
        const baseMeta = getCurrentBaseMeta();
        const hLabel = HEIGHT_OPTIONS.find((h) => h.id === form.recipe.body?.height)?.label?.split('（')[0] || '中等';
        const bLabel = BUILD_OPTIONS.find((b) => b.id === form.recipe.body?.build)?.label || '匀称';
        const bustLabel = baseMeta.gender === 'fem'
            ? (BUST_OPTIONS.find((b) => b.id === (form.recipe.body?.bust || baseMeta.defaultBust))?.label || '')
            : '';
        const outfitPart = kit?.layers?.find((l) => l.id === 'outfit')?.parts?.find((p) => p.id === form.recipe.picks.outfit);
        const hairPart = kit?.layers?.find((l) => l.id === 'hair')?.parts?.find((p) => p.id === form.recipe.picks.hair);
        const gearPart = kit?.layers?.find((l) => l.id === 'gear')?.parts?.find((p) => p.id === form.recipe.picks.gear);
        return [
            baseMeta.ageGroup,
            baseMeta.faceShape,
            `身高${hLabel}`,
            bLabel,
            bustLabel,
            hairPart?.label || '',
            outfitPart?.label ? `身穿${outfitPart.label}` : '身穿贴身背心',
            gearPart?.label ? `佩戴${gearPart.label}` : '',
        ].filter(Boolean).join('，');
    }

    function render() {
        const el = ensureMounted();
        if (!el) return;
        const kit = getKit();
        const baseLayer = kit?.layers?.find((l) => l.id === 'base');
        const outfitLayer = kit?.layers?.find((l) => l.id === 'outfit');
        const hairLayer = kit?.layers?.find((l) => l.id === 'hair');
        const gearLayer = kit?.layers?.find((l) => l.id === 'gear');
        const extraLayers = (kit?.layers || []).filter((l) => !l.hiddenInUi && !['base', 'outfit', 'hair', 'gear'].includes(l.id));
        const hairColors = kit?.palettes?.hair || [];
        const outfitColors = kit?.palettes?.outfit || [];

        const allBaseParts = (baseLayer?.parts || []).map((p) => resolveBaseMetaForPart(p));
        const femBases = allBaseParts.filter((m) => m.gender === 'fem');
        const mascBases = allBaseParts.filter((m) => m.gender !== 'fem');
        const availableKits = spriteKits?.list?.() || (spriteProvider?.listKits?.() || []).map((k) => ({
            kitId: k.kitId,
            name: k.name,
            artStyle: k.style?.artStyle || '',
            mode: k.mode,
        }));

        const scenNames = { shelter: '旧砖窖营火', caravan: '翻覆商队残部', ruin_outpost: '旧哨站废墟' };
        const diffNames = { relaxed: '休整模式', standard: '标准求生', hard: '焦土硬核' };
        const baseMeta = getCurrentBaseMeta();
        const isFem = baseMeta.gender === 'fem';
        const isChild = isChildBase(kit, form.recipe.picks.base);
        const curBust = form.recipe.body?.bust || baseMeta.defaultBust || 'medium';
        const layersCount = Object.values(form.recipe.picks || {}).filter(Boolean).length + (previewWounds ? 1 : 0);
        const starterDeckPreview = describeOccupationStarterPreview(form.occupation);
        const heroSkillSummary = describeEffects(starterDeckPreview.heroSkillEffects || []);

        el.innerHTML = `
          <div class="igs-pc-shell">
            <div class="igs-pc-head">
              <div class="igs-pc-title-wrap">
                <span class="igs-pc-hazard"></span>
                <h2 class="igs-pc-title">主角档案</h2>
              </div>
              <span class="igs-pc-step-tag">${escapeHtml(scenNames[form.scenario] || form.scenario)} · ${escapeHtml(diffNames[form.difficulty] || form.difficulty)}</span>
            </div>
            <div class="igs-pc-body">
              <div class="igs-pc-preview-col">
                <div class="igs-pc-stage">
                  <div class="igs-pc-stage-badge">
                    <span class="igs-pc-pill" data-pc-source-badge>${layersCount} 层</span>
                    <span class="igs-pc-pill">${escapeHtml(baseMeta.faceShape)}</span>
                  </div>
                  <img data-pc-preview-img src="${escapeHtml(previewUrl)}" alt="主角立绘" />
                </div>
                <div class="igs-pc-preview-meta">
                  <div><strong>${escapeHtml(form.name || '未命名')}</strong> · ${escapeHtml(form.occupation)}</div>
                  <div>${escapeHtml(buildAppearanceSummary())}</div>
                </div>
                <div class="igs-pc-preview-actions">
                  <button type="button" class="igs-pc-btn" style="flex:1;" data-pc-action="reroll">随机</button>
                  <button type="button" class="igs-pc-btn" data-pc-action="toggle-wound">${previewWounds ? '关闭战伤' : '战伤预览'}</button>
                </div>
              </div>

              <div class="igs-pc-form-col">
                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title"><span>1. 基本信息</span></div>
                  <div class="igs-pc-field-row">
                    <label class="igs-pc-label">
                      姓名
                      <input type="text" class="igs-pc-input" data-pc-input="name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="主角姓名" />
                    </label>
                    <label class="igs-pc-label">
                      简述
                      <input type="text" class="igs-pc-input" data-pc-input="bio" maxlength="120" value="${escapeHtml(form.bio)}" placeholder="背景或性格" />
                    </label>
                  </div>
                  <div class="igs-pc-occ-grid">
                    ${OCCUPATIONS.map((occ) => `
                      <button type="button" class="igs-pc-occ-card" data-pc-action="pick-occ" data-occ="${escapeHtml(occ.id)}" data-active="${form.occupation === occ.id ? '1' : '0'}" title="${escapeHtml(occ.desc)}">
                        <span class="igs-pc-occ-name">${escapeHtml(occ.label)}</span>
                        <span class="igs-pc-occ-perk">${escapeHtml(occ.perk)}</span>
                      </button>
                    `).join('')}
                  </div>
                  <div class="igs-pc-deck-preview" data-pc-starter-deck>
                    <div class="igs-pc-deck-head">
                      <span>初始战斗卡组（${escapeHtml(starterDeckPreview.archetypeLabel)}原型 · ${starterDeckPreview.deckSize} 张）</span>
                      <span>基础生命 ${starterDeckPreview.hp}</span>
                    </div>
                    <div class="igs-pc-deck-meta">
                      职业被动：<strong>${escapeHtml(starterDeckPreview.classPassiveName)}</strong>（${escapeHtml(starterDeckPreview.classPassiveDesc)}）｜ 人物技能：<strong>${escapeHtml(starterDeckPreview.heroSkillName)}</strong>${heroSkillSummary ? `（${escapeHtml(heroSkillSummary)}）` : ''}
                    </div>
                    <div class="igs-pc-deck-cards">
                      ${starterDeckPreview.cards.map((c) => `
                        <span class="igs-pc-deck-card" data-type="${escapeHtml(c.type)}" title="${escapeHtml(describeEffects(c.effects || []))}">
                          <span class="igs-pc-deck-cost">${escapeHtml(c.cost)}费</span>
                          <span>${escapeHtml(c.name)}</span>
                          <span class="igs-pc-deck-qty">×${c.copies}</span>
                        </span>
                      `).join('')}
                    </div>
                  </div>
                </div>

                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title">
                    <span>2. 脸型与体型</span>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      ${availableKits.length > 0 ? `
                        <select class="igs-pc-input" style="height:24px;font-size:11.5px;padding:0 6px;" data-pc-select="kitId" title="立绘套件">
                          ${availableKits.map((k) => `<option value="${escapeHtml(k.kitId)}" ${k.kitId === form.kitId ? 'selected' : ''}>${escapeHtml(k.name)}${k.artStyle ? ` (${escapeHtml(k.artStyle)})` : ''}</option>`).join('')}
                        </select>
                      ` : ''}
                      ${spriteKits ? `<button type="button" class="igs-pc-chip" style="height:24px;font-size:11px;" data-pc-action="toggle-import-kit">${importPanelOpen ? '收起' : '+ 导入套件'}</button>` : ''}
                      <button type="button" class="igs-pc-chip" style="height:24px;font-size:11px;" data-pc-action="apply-face-pairing">套用推荐</button>
                    </div>
                  </div>
                  ${importPanelOpen ? `
                    <div style="display:flex;flex-direction:column;gap:6px;padding:8px;border:1px dashed #6a5b44;border-radius:2px;background:rgba(16,14,11,0.75);">
                      <div style="display:flex;gap:6px;">
                        <input type="text" class="igs-pc-input" style="flex:1;height:28px;font-size:12px;" data-pc-input="importUrl" value="${escapeHtml(importUrlDraft)}" placeholder="sprite-kit.json URL" />
                        <button type="button" class="igs-pc-btn" style="height:28px;font-size:12px;" data-primary="1" data-pc-action="import-kit-url">加载</button>
                      </div>
                      ${importStatus ? `<div style="font-size:11.5px;color:#f3d286;">${escapeHtml(importStatus)}</div>` : ''}
                    </div>
                  ` : ''}
                  ${femBases.length ? `
                    <div class="igs-pc-sub-label">女性</div>
                    <div class="igs-pc-chips">
                      ${femBases.map((m) => `
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="base" data-part="${escapeHtml(m.id)}" data-active="${form.recipe.picks.base === m.id ? '1' : '0'}">${escapeHtml(m.shortLabel)}</button>
                      `).join('')}
                    </div>
                  ` : ''}
                  ${mascBases.length ? `
                    <div class="igs-pc-sub-label">男性</div>
                    <div class="igs-pc-chips">
                      ${mascBases.map((m) => `
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="base" data-part="${escapeHtml(m.id)}" data-active="${form.recipe.picks.base === m.id ? '1' : '0'}">${escapeHtml(m.shortLabel)}</button>
                      `).join('')}
                    </div>
                  ` : ''}
                  <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:4px;">
                    <div class="igs-pc-chips">
                      ${HEIGHT_OPTIONS.map((h) => `
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-height" data-height="${h.id}" data-active="${(form.recipe.body?.height || 'average') === h.id ? '1' : '0'}">身高：${h.label}</button>
                      `).join('')}
                    </div>
                    <div class="igs-pc-chips">
                      ${BUILD_OPTIONS.map((b) => `
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-build" data-build="${b.id}" data-active="${(form.recipe.body?.build || 'average') === b.id ? '1' : '0'}">体型：${b.label}</button>
                      `).join('')}
                    </div>
                    ${isFem && !isChild ? `
                      <div class="igs-pc-chips">
                        ${BUST_OPTIONS.map((b) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-bust" data-bust="${b.id}" data-active="${curBust === b.id ? '1' : '0'}">胸型：${b.label}</button>
                        `).join('')}
                      </div>
                    ` : ''}
                  </div>
                </div>

                <div class="igs-pc-section">
                  <div class="igs-pc-sec-title"><span>3. 发型、服装与配饰</span></div>
                  ${hairLayer ? `
                    <div style="display:flex;flex-direction:column;gap:6px;">
                      <div class="igs-pc-chips">
                        ${hairLayer.parts.map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="hair" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.hair === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                      <div class="igs-pc-swatches">
                        <span style="font-size:11.5px;color:#b5a88f;">发色：</span>
                        ${hairColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="hair" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.hair === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${outfitLayer ? `
                    <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px;">
                      <div class="igs-pc-chips">
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="" data-active="${!form.recipe.picks.outfit ? '1' : '0'}">贴身背心</button>
                        ${outfitLayer.parts.map((p) => {
                          const allowed = isPartAllowedInCreator(kit, form.recipe.picks, 'outfit', p);
                          return `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="outfit" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.outfit === p.id ? '1' : '0'}" ${allowed ? '' : 'disabled title="当前素体不可选用此服装"'}>${escapeHtml(p.label)}</button>`;
                        }).join('')}
                      </div>
                      <div class="igs-pc-swatches">
                        <span style="font-size:11.5px;color:#b5a88f;">服色：</span>
                        <button type="button" class="igs-pc-chip" style="height:22px;padding:0 7px;font-size:11px;" data-pc-action="pick-color" data-layer="outfit" data-color="" data-active="${!form.recipe.palette?.outfit ? '1' : '0'}">原色</button>
                        ${outfitColors.map((c) => `
                          <button type="button" class="igs-pc-swatch" data-pc-action="pick-color" data-layer="outfit" data-color="${escapeHtml(c)}" data-active="${form.recipe.palette?.outfit === c ? '1' : '0'}" style="background:${escapeHtml(c)}" title="${escapeHtml(c)}"></button>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                  ${gearLayer ? `
                    <div class="igs-pc-chips" style="margin-top:4px;">
                      <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="gear" data-part="" data-active="${!form.recipe.picks.gear ? '1' : '0'}">无配饰</button>
                      ${gearLayer.parts.map((p) => `
                        <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="gear" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks.gear === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                      `).join('')}
                    </div>
                  ` : ''}
                  ${extraLayers.map((layer) => `
                    <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px;">
                      <div class="igs-pc-sub-label">${escapeHtml(layer.label)}</div>
                      <div class="igs-pc-chips">
                        ${layer.required ? '' : `<button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="${escapeHtml(layer.id)}" data-part="" data-active="${!form.recipe.picks[layer.id] ? '1' : '0'}">无</button>`}
                        ${layer.parts.map((p) => `
                          <button type="button" class="igs-pc-chip" data-pc-action="pick-part" data-layer="${escapeHtml(layer.id)}" data-part="${escapeHtml(p.id)}" data-active="${form.recipe.picks[layer.id] === p.id ? '1' : '0'}">${escapeHtml(p.label)}</button>
                        `).join('')}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>
            <div class="igs-pc-foot">
              <span class="igs-pc-status" data-pc-status>${escapeHtml(statusMessage)}</span>
              <div style="display:flex;gap:8px;">
                <button type="button" class="igs-pc-btn" data-pc-action="close" ${submitting ? 'disabled' : ''}>返回</button>
                <button type="button" class="igs-pc-btn" data-primary="1" data-pc-action="confirm" ${submitting ? 'disabled' : ''}>${submitting ? '进入中…' : '确认进入'}</button>
              </div>
            </div>
          </div>
        `;
    }

    function handleInput(ev) {
        const input = ev.target?.closest?.('[data-pc-input]');
        if (!input) return;
        const field = input.getAttribute('data-pc-input');
        if (field === 'name') form.name = String(input.value || '').slice(0, 24);
        if (field === 'bio') form.bio = String(input.value || '').slice(0, 120);
        if (field === 'importUrl') importUrlDraft = String(input.value || '').trim();
    }

    async function switchActiveKit(nextKitId) {
        const kit = spriteProvider?.getKit?.(nextKitId);
        if (!kit || kit.kitId !== nextKitId) return;
        form.kitId = kit.kitId;
        spriteKits?.setActiveKit?.(kit.kitId, { persist: true });
        const rolled = rollRecipe(kit, { seed: `pc-kit-${kit.kitId}-${Date.now()}` });
        if (rolled.ok && rolled.recipe) {
            form.recipe = rolled.recipe;
        }
        render();
        await refreshPreview();
    }

    async function handleChange(ev) {
        const sel = ev.target?.closest?.('[data-pc-select="kitId"]');
        if (!sel || submitting) return;
        await switchActiveKit(String(sel.value || '').trim());
    }

    async function handleClick(ev) {
        const btn = ev.target?.closest?.('[data-pc-action]');
        if (!btn || submitting) return;
        const action = btn.getAttribute('data-pc-action');

        if (action === 'close') {
            close();
            return;
        }
        if (action === 'toggle-import-kit') {
            importPanelOpen = !importPanelOpen;
            importStatus = '';
            render();
            return;
        }
        if (action === 'import-kit-url' && spriteKits) {
            if (!importUrlDraft) {
                importStatus = '请先粘贴外部 sprite-kit.json 链接。';
                render();
                return;
            }
            importStatus = '正在拉取并校验外部立绘套件…';
            render();
            const res = await spriteKits.loadFromUrl(importUrlDraft, { setActive: true, persist: true });
            if (res.ok && res.kit) {
                importStatus = `已成功加载并切换至「${res.kit.name}」（v${res.kit.kitVersion}）`;
                importPanelOpen = false;
                await switchActiveKit(res.kit.kitId);
            } else {
                importStatus = res.message || `加载失败：${res.reason || '校验未通过'}`;
                render();
            }
            return;
        }
        if (action === 'toggle-wound') {
            previewWounds = !previewWounds;
            render();
            await refreshPreview();
            return;
        }
        if (action === 'apply-face-pairing') {
            const kit = getKit();
            const meta = getCurrentBaseMeta();
            form.recipe.picks = sanitizeCreatorPicks(kit, {
                ...form.recipe.picks,
                hair: meta.recommendedHairs?.[0] || form.recipe.picks.hair || 'short',
                outfit: meta.recommendedOutfits?.[0] || form.recipe.picks.outfit || 'scout',
            });
            form.recipe.body = {
                height: meta.defaultHeight,
                build: meta.defaultBuild,
                ...(meta.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
            };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'reroll') {
            const kit = getKit();
            if (kit) {
                rollSeq += 1;
                const res = rollRecipe(kit, { seed: `pc-roll-${Date.now()}-${rollSeq}` });
                if (res.ok && res.recipe) {
                    form.recipe = res.recipe;
                    render();
                    await refreshPreview();
                }
            }
            return;
        }
        if (action === 'pick-occ') {
            const kit = getKit();
            const occId = btn.getAttribute('data-occ');
            const occ = OCCUPATIONS.find((o) => o.id === occId);
            if (occ) {
                form.occupation = occ.id;
                const isFem = getCurrentBaseMeta().gender === 'fem';
                form.recipe.picks = sanitizeCreatorPicks(kit, { ...form.recipe.picks, ...(isFem && occ.femPreset ? occ.femPreset : occ.preset) });
                render();
                await refreshPreview();
            }
            return;
        }
        if (action === 'pick-part') {
            const kit = getKit();
            const layer = btn.getAttribute('data-layer');
            const part = btn.getAttribute('data-part') || '';
            if (!layer) return;
            if (part && layer !== 'base' && kit) {
                const layerObj = kit.layers?.find((l) => l.id === layer);
                const partObj = layerObj?.parts?.find((p) => p.id === part);
                if (partObj && !isPartAllowedInCreator(kit, form.recipe.picks, layer, partObj)) {
                    statusMessage = '当前素体不可选用该部件。';
                    render();
                    return;
                }
            }
            const prevGender = layer === 'base' ? getCurrentBaseMeta().gender : '';
            if (!part) delete form.recipe.picks[layer];
            else form.recipe.picks[layer] = part;
            if (layer === 'base') {
                const partObj = kit?.layers?.find((l) => l.id === 'base')?.parts?.find((p) => p.id === part);
                const meta = partObj ? resolveBaseMetaForPart(partObj) : BASE_TEMPLATE_META[part];
                if (meta) {
                    form.recipe.body = {
                        height: meta.defaultHeight,
                        build: meta.defaultBuild,
                        ...(meta.gender === 'fem' ? { bust: meta.defaultBust || 'medium' } : {}),
                    };
                    if (meta.gender !== prevGender) {
                        if (meta.recommendedHairs?.[0]) form.recipe.picks.hair = meta.recommendedHairs[0];
                        if (meta.recommendedOutfits?.[0] && form.recipe.picks.outfit) {
                            form.recipe.picks.outfit = meta.recommendedOutfits[0];
                        }
                    }
                    if (part === 'masc_older') form.recipe.palette = { ...(form.recipe.palette || {}), hair: '#7f8389' };
                }
                form.recipe.picks = sanitizeCreatorPicks(kit, form.recipe.picks);
            }
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-height') {
            const h = btn.getAttribute('data-height') || 'average';
            form.recipe.body = { ...(form.recipe.body || { build: 'average' }), height: h };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-build') {
            const b = btn.getAttribute('data-build') || 'average';
            form.recipe.body = { ...(form.recipe.body || { height: 'average' }), build: b };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-bust') {
            const bust = btn.getAttribute('data-bust') || 'medium';
            form.recipe.body = { ...(form.recipe.body || { height: 'average', build: 'average' }), bust };
            render();
            await refreshPreview();
            return;
        }
        if (action === 'pick-color') {
            const layer = btn.getAttribute('data-layer');
            const color = btn.getAttribute('data-color') || '';
            if (!layer) return;
            const nextPalette = { ...(form.recipe.palette || {}) };
            if (color) nextPalette[layer] = color;
            else delete nextPalette[layer];
            form.recipe.palette = nextPalette;
            render();
            await refreshPreview();
            return;
        }
        if (action === 'confirm') {
            const cleanName = String(form.name || '').trim() || '林野';
            const baseMeta = getCurrentBaseMeta();
            const occMeta = OCCUPATIONS.find((o) => o.id === form.occupation) || OCCUPATIONS[0];
            submitting = true;
            statusMessage = '正在自动建立主角缝合立绘…';
            render();
            try {
                let portraitUrl = previewUrl;
                if (spriteProvider && typeof spriteProvider.resolveAsync === 'function') {
                    const composed = await spriteProvider.resolveAsync(cleanName, '平和', {
                        kitId: form.recipe.kitId,
                        recipe: form.recipe,
                        ignoreManual: true,
                    });
                    if (composed?.url) portraitUrl = composed.url;
                }
                const payload = {
                    scenario: form.scenario,
                    difficulty: form.difficulty,
                    portraitUrl,
                    protagonist: {
                        name: cleanName,
                        gender: baseMeta.gender === 'fem' ? '女' : '男',
                        ageGroup: baseMeta.ageGroup,
                        faceShape: baseMeta.faceShape,
                        height: form.recipe.body?.height || 'average',
                        build: form.recipe.body?.build || 'average',
                        ...(baseMeta.gender === 'fem' ? { bust: form.recipe.body?.bust || baseMeta.defaultBust || 'medium' } : {}),
                        occupation: occMeta.id,
                        trait: occMeta.perk,
                        bio: String(form.bio || '').trim(),
                        appearance: buildAppearanceSummary(),
                        recipe: structuredClone(form.recipe),
                    },
                };
                submitting = false;
                close();
                if (typeof onConfirmStart === 'function') {
                    void Promise.resolve(onConfirmStart(payload)).catch(() => {});
                }
            } catch (err) {
                statusMessage = `立绘建立异常：${String(err?.message || err)}`;
                submitting = false;
                render();
            }
        }
    }

    async function open({ scenario = 'shelter', difficulty = 'standard' } = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        form.scenario = String(scenario || 'shelter');
        form.difficulty = String(difficulty || 'standard');
        const activeId = spriteKits?.getActiveKitId?.() || spriteProvider?.getDefaultKitId?.() || form.kitId;
        if (activeId && activeId !== form.kitId) {
            const nextKit = spriteProvider?.getKit?.(activeId);
            if (nextKit) {
                form.kitId = nextKit.kitId;
                const rolled = rollRecipe(nextKit, { seed: `pc-init-${nextKit.kitId}` });
                if (rolled.ok && rolled.recipe) form.recipe = rolled.recipe;
            }
        }
        submitting = false;
        statusMessage = '实时选择画风套件、多款脸型、年纪、女性身材胸型、发型与修身配套服装，确认后即刻启程。';
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'dom-unavailable' };
        isOpen = true;
        el.setAttribute('data-open', '1');
        render();
        await refreshPreview();
        return { ok: true };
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
            root.removeEventListener('input', handleInput);
            root.removeEventListener('change', handleChange);
            root.remove();
            root = null;
        }
    }

    return {
        open,
        close,
        getState: () => ({ open: isOpen, submitting, form: structuredClone(form), previewSource }),
        destroy,
    };
}
