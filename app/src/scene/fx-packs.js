// 题材包登记中心：静态 import 各包的清单模块，合并成日常演出各中心表要用的数据。
// 包只填自己的 PACK 对象（V fx-pack-<id>.js），不碰中心表；字段与约定见 docs/FX_PACK_CONTRACT.md。
// 清单模块及其辅助文件不许 import daily-fx-directives / fx-daily-model / fx-daily-prompt / prompt-triggers / fx-era /
// fx-daily / fx-daily-sfx / scene-audio / 本文件（会成环）；需要的原语由调用方传参。
import { PACK as transform } from '../visual/igs-ui/fx-pack-transform.js';
import { PACK as beats } from '../visual/igs-ui/fx-pack-beats.js';
import { PACK as festival } from '../visual/igs-ui/fx-pack-festival.js';
import { PACK as variety } from '../visual/igs-ui/fx-pack-variety.js';
import { PACK as harem } from '../visual/igs-ui/fx-pack-harem.js';
import { PACK as abo } from '../visual/igs-ui/fx-pack-abo.js';
import { PACK as myth } from '../visual/igs-ui/fx-pack-myth.js';
import { PACK as wuxia } from '../visual/igs-ui/fx-pack-wuxia.js';
import { PACK as nsfw } from '../visual/igs-ui/fx-pack-nsfw.js';
import { PACK as coc } from '../visual/igs-ui/fx-pack-coc.js';
import { PACK as places } from '../visual/igs-ui/fx-pack-places.js';
import { PACK as idol } from '../visual/igs-ui/fx-pack-idol.js';
import { PACK as camera } from '../visual/igs-ui/fx-pack-camera.js';
import { buildPackRegistry, packBlockKey, packSwitchPath } from './fx-pack-registry.js';

export { normalizePack, validatePacks, buildPackRegistry, packSwitchKey, packSwitchPath, packSwitchOn, packBlockKey, packRequiresMet } from './fx-pack-registry.js';

const REGISTRY = buildPackRegistry([transform, beats, festival, variety, harem, abo, myth, wuxia, nsfw, coc, places, idol, camera]);

export const FX_PACKS = REGISTRY.packs;
export const FX_PACK_IDS = REGISTRY.ids;
// 有 kind 的包才进设置器、提示词块与按需触发；空壳包不产生任何东西。
export const FX_PACKS_ACTIVE = REGISTRY.active;
export const FX_PACK_KINDS = REGISTRY.kinds;
export const FX_PACK_LABELS = REGISTRY.labels;
export const FX_PACK_TRIGGER_WORDS = REGISTRY.triggerWords;
export const FX_PACK_PROMPT_LINES = REGISTRY.promptLines;
export const FX_PACK_GRAMMAR_LINES = REGISTRY.grammarLines;
export const FX_PACK_BUILDERS = REGISTRY.builders;
export const FX_PACK_SFX_DEFS = REGISTRY.sfx;
export const FX_PACK_STYLE_TEXT = REGISTRY.styleText;
export const FX_PACK_AMBIENCE_HTML = REGISTRY.ambienceHtml;
export const FX_PACK_STILL_KINDS = REGISTRY.stillKinds;
export const FX_PACK_AMBIENT_KINDS = REGISTRY.ambientKinds;
export const FX_PACK_AMBIENT_LABELS = REGISTRY.ambientLabels;
// 持续状态滤镜（B5）：包登记的类型 { id: { aliases, filter, edge } } 拆出的别名表与样式表。
export const FX_PACK_STATE_ALIASES = REGISTRY.stateAliases;
export const FX_PACK_STATE_STYLES = REGISTRY.stateStyles;
// 带自有开关的包在 readerSettings 顶层多一个设置组（如 aboFx），归一化函数由 FX_SETTINGS_NORMALIZERS 并入。
export const FX_PACK_SETTING_GROUPS = REGISTRY.settingGroups;
export const FX_PACK_WORLDVIEW_OFF = REGISTRY.worldviewOff;

export const getPack = REGISTRY.get;
export const packOfKind = REGISTRY.ownerOf;
export const parsePackFxBody = REGISTRY.parse;
export const packFxOf = REGISTRY.itemOf;
export const resolvePackAmbience = REGISTRY.resolveAmbience;
export const packAmbientCandidates = REGISTRY.ambientCandidates;
export const createPackVoices = REGISTRY.voices;

export function isPackKind(kind) {
    return REGISTRY.ownerOf(kind) !== null;
}

// 时代：整包 era 加逐 kind 覆盖（eraKinds 的值为 'modern' | 'ancient' | null，null 表示该 kind 不限）。
export function packEraTables() {
    return REGISTRY.eraTables;
}

// 设置动作允许写入的包开关路径（readerSettings. 之后的部分）。
export function isPackSwitchPath(path) {
    return FX_PACKS_ACTIVE.some((pack) => packSwitchPath(pack) === path);
}

export const FX_PACK_BLOCK_KEYS = Object.freeze(FX_PACKS_ACTIVE.map((pack) => packBlockKey(pack.id)));
