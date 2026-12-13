// 生存版阅读器立绘解析包装器（通过 build-survival.js SURVIVAL_UI_ALIASES 注入，上游 reader-sprite-asset.js 零改动）：
// 捏脸主角使用当前存档配方；其他人仍然手动立绘（含临时立绘）优先。

import { resolveReaderSpriteAsset as resolveOriginalReaderSpriteAsset } from '../visual/igs-ui/reader-sprite-asset.js';
import { isNonSpriteSpeaker } from '../scene/asset-match.js';

export function resolveReaderSpriteAsset(character, mood, ctx = {}, outfit = '') {
    const name = String(character || '').trim();
    const lead = ctx.survivalLead?.name === name ? ctx.survivalLead : null;
    const hit = lead ? null : resolveOriginalReaderSpriteAsset(character, mood, ctx, outfit);
    if (hit && hit.url) return hit;

    if (!name || (!lead && isNonSpriteSpeaker(name))) return hit;

    const resolver = (typeof ctx?.survivalSpriteResolve === 'function' ? ctx.survivalSpriteResolve : null)
        || (typeof globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ === 'function' ? globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ : null);
    if (!resolver) return hit;

    try {
        const resolved = resolver(name, mood || '平和', lead ? { survivor: lead } : ctx, outfit || '');
        if (resolved && resolved.url) {
            return {
                ...(hit || {}),
                character: resolved.character || name,
                mood: resolved.mood || mood || '平和',
                url: resolved.url,
                slot: '默认',
                source: resolved.source || 'composed',
                quality: 'composed',
                outfit: outfit || '',
                selectionSource: 'survival-sprite-provider',
                reason: '',
                needsGeneration: false,
            };
        }
    } catch {
        // 解析失败时安全回落原始结果
    }
    return hit;
}
