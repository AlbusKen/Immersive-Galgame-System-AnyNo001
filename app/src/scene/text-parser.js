import { runTextPipeline } from './text-pipeline.js';

const TAG_ALIASES = Object.freeze({
    speaker: ['speaker', '角色', '说话人'],
    emotion: ['emotion', '情绪'],
    time: ['time', '时间'],
    weather: ['weather', '天气'],
    location: ['location', '地点', '位置'],
    generatedImage: ['generatedImage', '生图', '插图'],
});

const BARE_EMOTION_WORDS_RE = /^(?:平和|平静|冷静|警惕|喜悦|开心|高兴|愤怒|生气|悲伤|难过|疲惫|惊讶|恐惧|紧张|微笑|严肃|沉思|困惑|冷淡|温柔|害羞|羞涩|得意|无奈|担忧|焦虑|中性|neutral|calm|happy|angry|sad|tired|alert)$/i;
const INLINE_DIRECTIVE_TAG_RE = /\[(igs-char|igs-bg|igs-scene|surv)\s*[:：]\s*([^\]\n]*)\]/gi;
const BARE_SPEAKER_EMOTION_LINE_RE = /^\s*\[([^\]\n]{1,32})\]\s*[:：]\s*([^\s\]\n]{1,16})\s*$/;

export function parseSceneText(text = '', options = {}) {
    const rawText = String(text || '');
    const pipeline = shouldUseTextPipeline(options)
        ? runTextPipeline(rawText, options)
        : createDefaultPipeline(rawText);
    const scene = {
        messageId: options.messageId == null ? null : options.messageId,
        text: '',
        textSource: pipeline.textSource,
        formattedText: pipeline.formattedText,
        sourceKind: pipeline.sourceKind,
        formatSourceKind: pipeline.formatSourceKind,
        textPipelineWarnings: pipeline.warnings,
        textPipelineErrors: pipeline.errors,
    };
    const body = [];
    const explicitKeys = new Set();

    for (const line of String(pipeline.formattedText || '').split(/\r?\n/)) {
        const tag = parseTag(line);
        if (tag) {
            const { appliedKeys, bodyLine } = applyTagWithRemainder(scene, tag, options);
            for (const k of appliedKeys) explicitKeys.add(k);
            if (bodyLine) body.push(bodyLine);
            continue;
        }
        const bareEmotionLine = parseBareSpeakerEmotionLine(line);
        if (bareEmotionLine) {
            if (bareEmotionLine.speaker) {
                scene.speaker = bareEmotionLine.speaker;
                explicitKeys.add('speaker');
            }
            if (bareEmotionLine.emotion) {
                scene.emotion = bareEmotionLine.emotion;
                explicitKeys.add('emotion');
            }
            continue;
        }
        const cleanedLine = stripInlineDirectiveTags(line, scene, explicitKeys, options);
        if (cleanedLine !== null) {
            body.push(cleanedLine);
        }
    }

    scene.text = body.join('\n').trim();
    // 场景素材模式逐段按 [名]：判定台词；整段剥前缀会吞掉首段台词名或「她小声嘀咕：」之类旁白。
    if (options.keepSpeakerPrefix !== true) parseSpeakerPrefix(scene);
    applyScenePatch(scene, pipeline.scenePatch, {
        explicitKeys,
        overrideExplicitTags: pipeline.overrideExplicitTags,
    });
    return scene;
}

function parseTag(line) {
    const match = String(line).match(/^\s*\[([^:\]：]+)\s*[:：]\s*(.*?)\]\s*$/);
    if (!match) return null;
    return {
        key: match[1].trim(),
        value: match[2].trim(),
    };
}

function applyTagWithRemainder(scene, tag, options = {}) {
    const keyLower = String(tag.key || '').trim().toLowerCase();
    if (keyLower === 'igs-char') {
        const parts = String(tag.value || '').split('|').map((s) => s.trim());
        const appliedKeys = [];
        const spk = parts[0] || '';
        const emo = parts[1] || '';
        const dialogue = parts.length >= 3 ? parts.slice(2).join('|').trim() : '';
        if (spk) {
            scene.speaker = spk;
            appliedKeys.push('speaker');
        }
        if (emo) {
            scene.emotion = emo;
            appliedKeys.push('emotion');
        }
        if (dialogue && !BARE_EMOTION_WORDS_RE.test(dialogue)) {
            const bodyLine = options.keepSpeakerPrefix === true && spk
                ? `[${spk}]：${dialogue}`
                : dialogue;
            return { appliedKeys, bodyLine };
        }
        return { appliedKeys, bodyLine: '' };
    }
    if (keyLower === 'igs-bg' || keyLower === 'igs-scene') {
        const parts = String(tag.value || '').split('|').map((s) => s.trim());
        const appliedKeys = [];
        if (parts[0]) {
            scene.location = parts[0];
            appliedKeys.push('location');
        }
        if (parts[1]) {
            scene.time = parts[1];
            appliedKeys.push('time');
        }
        if (parts[2]) {
            scene.weather = parts[2];
            appliedKeys.push('weather');
        }
        return { appliedKeys, bodyLine: '' };
    }
    if (keyLower === 'surv') {
        return { appliedKeys: [], bodyLine: '' };
    }
    const appliedKey = applyTag(scene, tag);
    return { appliedKeys: appliedKey ? [appliedKey] : [], bodyLine: '' };
}

function parseBareSpeakerEmotionLine(line) {
    const match = String(line || '').match(BARE_SPEAKER_EMOTION_LINE_RE);
    if (!match) return null;
    const candidateSpeaker = match[1].trim();
    const candidateEmotion = match[2].trim();
    if (!candidateSpeaker || !BARE_EMOTION_WORDS_RE.test(candidateEmotion)) return null;
    return { speaker: candidateSpeaker, emotion: candidateEmotion };
}

function stripInlineDirectiveTags(line, scene, explicitKeys, options = {}) {
    const raw = String(line || '');
    if (!INLINE_DIRECTIVE_TAG_RE.test(raw)) return raw;
    INLINE_DIRECTIVE_TAG_RE.lastIndex = 0;
    const replaced = raw.replace(INLINE_DIRECTIVE_TAG_RE, (_full, rawKey, rawVal) => {
        const { appliedKeys, bodyLine } = applyTagWithRemainder(scene, {
            key: String(rawKey || '').trim(),
            value: String(rawVal || '').trim(),
        }, options);
        for (const k of appliedKeys) explicitKeys.add(k);
        return bodyLine || '';
    });
    const trimmed = replaced.trim();
    return trimmed ? trimmed : null;
}

function applyTag(scene, tag) {
    const normalizedKey = normalizeKey(tag.key);
    if (!normalizedKey) return null;
    if (normalizedKey === 'generatedImage') {
        scene.generatedImage = tag.value ? { source: 'text-tag', value: tag.value } : null;
        return normalizedKey;
    }
    scene[normalizedKey] = tag.value;
    return normalizedKey;
}

function normalizeKey(key) {
    return Object.entries(TAG_ALIASES).find(([, aliases]) => aliases.includes(key))?.[0] || null;
}

function parseSpeakerPrefix(scene) {
    if (scene.speaker || !scene.text) return;
    const match = scene.text.match(/^([^:：\n]{1,24})\s*[:：]\s*(.+)$/s);
    if (!match) return;
    if (match[1].trim().startsWith('@')) return;
    scene.speaker = match[1].trim();
    scene.text = match[2].trim();
}

function applyScenePatch(scene, patch = {}, options = {}) {
    for (const [key, value] of Object.entries(patch)) {
        if (!hasSceneValue(value)) continue;
        if (options.overrideExplicitTags !== true && options.explicitKeys && options.explicitKeys.has(key)) {
            continue;
        }
        scene[key] = key === 'generatedImage'
            ? normalizeGeneratedImage(value)
            : value;
    }
}

function normalizeGeneratedImage(value) {
    if (!value) return null;
    if (typeof value === 'string') {
        return {
            source: 'scene-regex-preset',
            value,
        };
    }
    return {
        ...value,
        source: value.source || 'scene-regex-preset',
    };
}

function hasSceneValue(value) {
    if (value == null) return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (typeof value === 'object' && 'value' in value) {
        return String(value.value || '').trim().length > 0;
    }
    return true;
}

function shouldUseTextPipeline(options = {}) {
    return Boolean(
        options.textFilterPreset
        || options.textFormatPreset
        || options.sceneRegexPreset,
    );
}

function createDefaultPipeline(rawText) {
    const normalizedText = String(rawText || '').trim();
    return {
        ok: true,
        raw: rawText,
        textSource: normalizedText,
        formattedText: normalizedText,
        imageSource: '',
        scenePatch: {},
        sourceKind: 'raw-text',
        formatSourceKind: 'raw-text',
        expectedTags: [],
        warnings: [],
        errors: [],
        overrideExplicitTags: false,
    };
}
