// survival_config 卡片加载器（计划第 10 节）：
// 从角色卡 data.extensions.survival_config 读取并按 v1 schema 严格校验。
// 缺失或校验失败时 fail-closed 停用生存版并输出结构化诊断报告，绝不静默降级为假配置。

import { validateSurvivalConfig } from './schema.js';

export function extractSurvivalConfigFromCard(cardOrContext) {
    if (!cardOrContext || typeof cardOrContext !== 'object') {
        return { found: false, raw: null, source: 'missing-context' };
    }
    // 1. 直接传入角色卡对象 { data: { extensions: { survival_config } } } 或 { extensions: { survival_config } }
    if (cardOrContext.data && typeof cardOrContext.data === 'object'
        && cardOrContext.data.extensions && typeof cardOrContext.data.extensions === 'object'
        && Object.prototype.hasOwnProperty.call(cardOrContext.data.extensions, 'survival_config')) {
        return { found: true, raw: cardOrContext.data.extensions.survival_config, source: 'card.data.extensions.survival_config' };
    }
    if (cardOrContext.extensions && typeof cardOrContext.extensions === 'object'
        && Object.prototype.hasOwnProperty.call(cardOrContext.extensions, 'survival_config')) {
        return { found: true, raw: cardOrContext.extensions.survival_config, source: 'card.extensions.survival_config' };
    }
    // 2. SillyTavern 上下文 { characters, characterId }
    if (Array.isArray(cardOrContext.characters) && cardOrContext.characterId != null) {
        const ch = cardOrContext.characters[cardOrContext.characterId];
        if (ch) return extractSurvivalConfigFromCard(ch);
    }
    return { found: false, raw: null, source: 'card-missing-survival-config' };
}

export function loadSurvivalConfig(cardOrContext) {
    const extracted = extractSurvivalConfigFromCard(cardOrContext);
    if (!extracted.found) {
        return {
            ok: false,
            enabled: false,
            reason: 'survival-config-missing',
            source: extracted.source,
            config: null,
            errors: [{
                path: 'data.extensions.survival_config',
                code: 'config-missing',
                message: '当前角色卡未包含 data.extensions.survival_config，生存版功能已停用。',
            }],
        };
    }

    let raw = extracted.raw;
    if (typeof raw === 'string') {
        try {
            raw = JSON.parse(raw);
        } catch (error) {
            return {
                ok: false,
                enabled: false,
                reason: 'survival-config-parse-error',
                source: extracted.source,
                config: null,
                errors: [{
                    path: 'data.extensions.survival_config',
                    code: 'invalid-json',
                    message: `survival_config JSON 解析失败：${error?.message || String(error)}`,
                }],
            };
        }
    }

    const validated = validateSurvivalConfig(raw);
    if (!validated.ok) {
        return {
            ok: false,
            enabled: false,
            reason: validated.reason,
            source: extracted.source,
            config: null,
            errors: validated.errors,
        };
    }

    return {
        ok: true,
        enabled: true,
        reason: null,
        source: extracted.source,
        config: validated.value,
        errors: [],
    };
}
