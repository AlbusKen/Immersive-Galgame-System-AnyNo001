// 回合日志 ops v1 判别联合 schema 校验。
// 覆盖设计 7.2 节全部 op；严格校验 v === 1，未知高版本 fail-closed，未知字段一律拒收。

export const OP_SCHEMA_VERSION = 1;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value, maxLen = 256) {
    return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen;
}

function isOptionalString(value, maxLen = 512) {
    return value === undefined || (typeof value === 'string' && value.length <= maxLen);
}

function isPosInt(value, min = 1, max = Number.MAX_SAFE_INTEGER) {
    return Number.isInteger(value) && value >= min && value <= max;
}

function isStringArray(value, { min = 0, max = 64 } = {}) {
    return Array.isArray(value)
        && value.length >= min
        && value.length <= max
        && value.every((item) => isNonEmptyString(item, 128));
}

function isRecipeShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['kitId', 'kitVersion', 'seed', 'picks', 'palette', 'body']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (!isNonEmptyString(value.kitId, 64)) return false;
    if (value.kitVersion !== undefined && !isNonEmptyString(String(value.kitVersion), 32)) return false;
    if (value.seed !== undefined && !isNonEmptyString(String(value.seed), 128)) return false;
    if (!isPlainObject(value.picks)) return false;
    if (value.palette !== undefined && !isPlainObject(value.palette)) return false;
    if (value.body !== undefined) {
        if (!isPlainObject(value.body)) return false;
        const bAllowed = new Set(['height', 'build', 'bust']);
        for (const k of Object.keys(value.body)) {
            if (!bAllowed.has(k)) return false;
        }
        if (value.body.height !== undefined && !['short', 'average', 'tall'].includes(value.body.height)) return false;
        if (value.body.build !== undefined && !['slim', 'average', 'stocky'].includes(value.body.build)) return false;
        if (value.body.bust !== undefined && value.body.bust !== '' && !['flat', 'medium', 'full'].includes(value.body.bust)) return false;
    }
    return true;
}

function isProtagonistShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['name', 'gender', 'ageGroup', 'faceShape', 'height', 'build', 'bust', 'occupation', 'trait', 'bio', 'appearance', 'recipe']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (value.name !== undefined && !isNonEmptyString(value.name, 40)) return false;
    if (value.gender !== undefined && !isOptionalString(value.gender, 24)) return false;
    if (value.ageGroup !== undefined && !isOptionalString(value.ageGroup, 32)) return false;
    if (value.faceShape !== undefined && !isOptionalString(value.faceShape, 32)) return false;
    if (value.height !== undefined && !['short', 'average', 'tall'].includes(value.height)) return false;
    if (value.build !== undefined && !['slim', 'average', 'stocky'].includes(value.build)) return false;
    if (value.bust !== undefined && value.bust !== '' && !['flat', 'medium', 'full'].includes(value.bust)) return false;
    if (value.occupation !== undefined && !isOptionalString(value.occupation, 48)) return false;
    if (value.trait !== undefined && !isOptionalString(value.trait, 80)) return false;
    if (value.bio !== undefined && !isOptionalString(value.bio, 240)) return false;
    if (value.appearance !== undefined && !isOptionalString(value.appearance, 240)) return false;
    if (value.recipe !== undefined && !isRecipeShape(value.recipe)) return false;
    return true;
}

function isResourceMap(value) {
    if (!isPlainObject(value)) return false;
    const entries = Object.entries(value);
    if (!entries.length) return false;
    return entries.every(([k, v]) => isNonEmptyString(k, 64) && typeof v === 'number' && Number.isFinite(v) && v > 0);
}

const OP_SPECS = Object.freeze({
    start: {
        allowed: ['v', 'op', 'scenario', 'difficulty', 'seed', 'protagonist', 'prologue'],
        validate(raw) {
            if (!isNonEmptyString(raw.scenario, 64)) return 'scenario';
            if (!isNonEmptyString(raw.difficulty, 64)) return 'difficulty';
            if (!isNonEmptyString(String(raw.seed ?? ''), 128)) return 'seed';
            if (raw.protagonist !== undefined && !isProtagonistShape(raw.protagonist)) return 'protagonist';
            if (raw.prologue !== undefined && typeof raw.prologue !== 'boolean') return 'prologue';
            return null;
        },
    },
    'camp-establish': {
        allowed: ['v', 'op', 'campName', 'terrainNote', 'initialSummary', 'bonusResources', 'unlockedRing'],
        validate(raw) {
            if (!isNonEmptyString(raw.campName, 64)) return 'campName';
            if (!isOptionalString(raw.terrainNote, 180)) return 'terrainNote';
            if (!isOptionalString(raw.initialSummary, 240)) return 'initialSummary';
            if (raw.bonusResources !== undefined && !isResourceMap(raw.bonusResources)) return 'bonusResources';
            if (raw.unlockedRing !== undefined && !isPosInt(raw.unlockedRing, 1, 2)) return 'unlockedRing';
            return null;
        },
    },
    clock: {
        allowed: ['v', 'op', 'advance', 'reason'],
        validate(raw) {
            if (!isPosInt(raw.advance, 1, 4)) return 'advance';
            if (!isOptionalString(raw.reason, 120)) return 'reason';
            return null;
        },
    },
    'build-start': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (raw.level !== undefined && !isPosInt(raw.level, 1, 10)) return 'level';
            return null;
        },
    },
    'build-cancel': {
        allowed: ['v', 'op', 'lotId', 'buildingId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            return null;
        },
    },
    'build-upgrade': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (!isPosInt(raw.level, 2, 10)) return 'level';
            return null;
        },
    },
    'build-demolish': {
        allowed: ['v', 'op', 'lotId', 'buildingId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            return null;
        },
    },
    assign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    unassign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (raw.post !== undefined && !isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    'survivor-meet': {
        allowed: ['v', 'op', 'survivorId', 'name', 'recipe'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.name, 64)) return 'name';
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    recruit: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    expel: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    attack: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    'expedition-depart': {
        allowed: ['v', 'op', 'expId', 'leader', 'squad', 'destId'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.leader, 64)) return 'leader';
            if (!isStringArray(raw.squad, { min: 0, max: 12 })) return 'squad';
            if (!isNonEmptyString(raw.destId, 64)) return 'destId';
            return null;
        },
    },
    'expedition-choice': {
        allowed: ['v', 'op', 'expId', 'index', 'choice'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index > 64) return 'index';
            if (!isNonEmptyString(raw.choice, 64)) return 'choice';
            return null;
        },
    },
    'expedition-return': {
        allowed: ['v', 'op', 'expId', 'outcome', 'summary', 'loot'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (raw.outcome !== undefined && !['returned', 'failed', 'auto', 'retreated'].includes(raw.outcome)) return 'outcome';
            if (!isOptionalString(raw.summary, 280)) return 'summary';
            if (raw.loot !== undefined && !isResourceMap(raw.loot)) return 'loot';
            return null;
        },
    },
    'expedition-quick-step': {
        allowed: ['v', 'op', 'expeditionId', 'expId', 'action'],
        validate(raw) {
            const id = raw.expeditionId !== undefined ? raw.expeditionId : raw.expId;
            if (!isNonEmptyString(id, 64)) return 'expeditionId';
            if (raw.expeditionId !== undefined && !isNonEmptyString(raw.expeditionId, 64)) return 'expeditionId';
            if (raw.expId !== undefined && !isNonEmptyString(raw.expId, 64)) return 'expId';
            if (raw.action !== undefined && !['step', 'advance', 'breakout'].includes(raw.action)) return 'action';
            return null;
        },
    },
    'chronicle-add': {
        allowed: ['v', 'op', 'chronicleId', 'kind', 'title', 'overview', 'details', 'impact', 'summary', 'participants', 'location', 'outcome', 'tags'],
        validate(raw) {
            if (!isNonEmptyString(raw.chronicleId, 96)) return 'chronicleId';
            if (raw.kind !== undefined && !['expedition', 'interaction', 'event', 'note'].includes(raw.kind)) return 'kind';
            if (!isNonEmptyString(raw.title, 100)) return 'title';
            if (!isOptionalString(raw.overview, 260)) return 'overview';
            if (!isOptionalString(raw.details, 480)) return 'details';
            if (!isOptionalString(raw.impact, 200)) return 'impact';
            if (!isNonEmptyString(raw.summary, 480)) return 'summary';
            if (raw.participants !== undefined && !isStringArray(raw.participants, { min: 0, max: 12 })) return 'participants';
            if (!isOptionalString(raw.location, 80)) return 'location';
            if (!isOptionalString(raw.outcome, 64)) return 'outcome';
            if (raw.tags !== undefined && !isStringArray(raw.tags, { min: 0, max: 10 })) return 'tags';
            return null;
        },
    },
    'event-trigger': {
        allowed: ['v', 'op', 'eventId', 'resolution'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!isOptionalString(raw.resolution, 160)) return 'resolution';
            return null;
        },
    },
    'event-ignore': {
        allowed: ['v', 'op', 'eventId'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            return null;
        },
    },
    'event-resolve': {
        allowed: ['v', 'op', 'eventId', 'choiceId', 'presetChoice', 'outcomeTextOverride'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!isNonEmptyString(raw.choiceId, 64)) return 'choiceId';
            if (!isOptionalString(raw.outcomeTextOverride, 320)) return 'outcomeTextOverride';
            if (raw.presetChoice !== undefined) {
                const pc = raw.presetChoice;
                if (!isPlainObject(pc) || !isNonEmptyString(pc.label, 64)) return 'presetChoice';
                if (!isOptionalString(pc.desc, 200) || !isOptionalString(pc.outcomeText, 320)) return 'presetChoice';
                if (pc.cost !== undefined && !isPlainObject(pc.cost)) return 'presetChoice';
                if (pc.effects !== undefined && !isPlainObject(pc.effects)) return 'presetChoice';
                if (pc.check !== undefined && !isPlainObject(pc.check)) return 'presetChoice';
            }
            return null;
        },
    },
    'event-spawn': {
        allowed: [
            'v', 'op', 'eventId', 'day', 'expiresDay', 'kind', 'badgeLabel', 'title', 'summary', 'storyLead', 'memoryHook',
            'anchorType', 'anchorId', 'npcId', 'npcName', 'xPct', 'yPct', 'aiGenerated', 'choices', 'onIgnore',
        ],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!Number.isInteger(raw.day) || raw.day < 1 || raw.day > 9999) return 'day';
            if (raw.expiresDay !== undefined && (!Number.isInteger(raw.expiresDay) || raw.expiresDay < raw.day || raw.expiresDay > 9999)) return 'expiresDay';
            if (!['urgent', 'anomaly', 'npc_visit'].includes(raw.kind)) return 'kind';
            if (!isNonEmptyString(raw.badgeLabel, 32)) return 'badgeLabel';
            if (!isNonEmptyString(raw.title, 64)) return 'title';
            if (!isNonEmptyString(raw.summary, 200)) return 'summary';
            if (!isOptionalString(raw.storyLead, 420)) return 'storyLead';
            if (!isOptionalString(raw.memoryHook, 96)) return 'memoryHook';
            if (raw.anchorType !== undefined && !['npc', 'lot', 'map'].includes(raw.anchorType)) return 'anchorType';
            if (raw.anchorId !== undefined && raw.anchorId !== null && !isOptionalString(raw.anchorId, 64)) return 'anchorId';
            if (raw.npcId !== undefined && raw.npcId !== null && !isOptionalString(raw.npcId, 64)) return 'npcId';
            if (!isOptionalString(raw.npcName, 48)) return 'npcName';
            if (raw.xPct !== undefined && (!Number.isFinite(raw.xPct) || raw.xPct < 0 || raw.xPct > 100)) return 'xPct';
            if (raw.yPct !== undefined && (!Number.isFinite(raw.yPct) || raw.yPct < 0 || raw.yPct > 100)) return 'yPct';
            if (raw.aiGenerated !== undefined && typeof raw.aiGenerated !== 'boolean') return 'aiGenerated';
            if (!Array.isArray(raw.choices) || raw.choices.length < 1 || raw.choices.length > 4) return 'choices';
            for (const c of raw.choices) {
                if (!isPlainObject(c) || !isNonEmptyString(c.id, 48) || !isNonEmptyString(c.label, 48)) return 'choices';
                if (!isOptionalString(c.desc, 120) || !isOptionalString(c.outcomeText, 240)) return 'choices';
                if (c.cost !== undefined && !isPlainObject(c.cost)) return 'choices';
                if (c.effects !== undefined && !isPlainObject(c.effects)) return 'choices';
                if (c.check !== undefined && !isPlainObject(c.check)) return 'choices';
            }
            if (raw.onIgnore !== undefined && !isPlainObject(raw.onIgnore)) return 'onIgnore';
            return null;
        },
    },
    'camp-craft': {
        allowed: ['v', 'op', 'recipeId'],
        validate(raw) {
            if (!['hot_meal', 'frag_grenade', 'caltrops', 'stim_shot', 'smoke_bomb'].includes(raw.recipeId)) return 'recipeId';
            return null;
        },
    },
    'cornerstone-pick': {
        allowed: ['v', 'op', 'orderId', 'cornerstoneId'],
        validate(raw) {
            if (!isNonEmptyString(raw.orderId, 64)) return 'orderId';
            if (!isNonEmptyString(raw.cornerstoneId, 64)) return 'cornerstoneId';
            return null;
        },
    },
    'combat-report': {
        allowed: ['v', 'op', 'combatId', 'reportId', 'outcome', 'used', 'wounds', 'growth'],
        validate(raw) {
            if (!isNonEmptyString(raw.combatId, 128)) return 'combatId';
            if (!isNonEmptyString(raw.reportId, 128)) return 'reportId';
            if (!['victory', 'defeat', 'flee', 'draw', 'cancelled'].includes(raw.outcome)) return 'outcome';
            if (raw.used !== undefined && !Array.isArray(raw.used)) return 'used';
            if (raw.wounds !== undefined && !Array.isArray(raw.wounds) && !isPlainObject(raw.wounds)) return 'wounds';
            if (raw.growth !== undefined && !Array.isArray(raw.growth) && !isPlainObject(raw.growth)) return 'growth';
            return null;
        },
    },
    'combat-panel': {
        allowed: ['v', 'op', 'kind', 'table', 'entry', 'entries', 'note', 'messageId'],
        validate(raw) {
            if (!isNonEmptyString(raw.kind, 64)) return 'kind';
            if (raw.table !== undefined && !isNonEmptyString(raw.table, 64)) return 'table';
            if (raw.entry !== undefined && !isPlainObject(raw.entry)) return 'entry';
            if (raw.entries !== undefined && (!Array.isArray(raw.entries) || !raw.entries.every(isPlainObject))) return 'entries';
            if (raw.note !== undefined && !isNonEmptyString(raw.note, 160)) return 'note';
            if (raw.messageId !== undefined && raw.messageId !== null && !Number.isInteger(raw.messageId) && !isNonEmptyString(String(raw.messageId), 64)) {
                return 'messageId';
            }
            return null;
        },
    },
    'recipe-edit': {
        allowed: ['v', 'op', 'survivorId', 'recipe'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    'survivor-action': {
        allowed: ['v', 'op', 'survivorId', 'action', 'resource', 'amount', 'milestone', 'delta'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!['treat', 'gift', 'spar', 'inspire', 'rest', 'bond-milestone', 'probe-clue', 'chat-favor'].includes(raw.action)) return 'action';
            if (!isOptionalString(raw.resource, 64)) return 'resource';
            if (raw.amount !== undefined && !isPosInt(raw.amount, 1, 10)) return 'amount';
            if (raw.milestone !== undefined && !isPosInt(raw.milestone, 1, 100)) return 'milestone';
            if (raw.delta !== undefined && (!Number.isInteger(raw.delta) || raw.delta < -20 || raw.delta > 20)) return 'delta';
            return null;
        },
    },
    trade: {
        allowed: ['v', 'op', 'give', 'take', 'partner'],
        validate(raw) {
            if (!isResourceMap(raw.give)) return 'give';
            if (!isResourceMap(raw.take)) return 'take';
            if (!isNonEmptyString(raw.partner, 64)) return 'partner';
            return null;
        },
    },
    edict: {
        allowed: ['v', 'op', 'edictId'],
        validate(raw) {
            if (!['none', 'overtime', 'rest_ration'].includes(raw.edictId)) return 'edictId';
            return null;
        },
    },
    'raid-respond': {
        allowed: ['v', 'op', 'raidId', 'mode', 'combatId'],
        validate(raw) {
            if (!isNonEmptyString(raw.raidId, 64)) return 'raidId';
            if (!['defend-auto', 'fight-in-person'].includes(raw.mode)) return 'mode';
            if (raw.combatId !== undefined && !isNonEmptyString(raw.combatId, 128)) return 'combatId';
            return null;
        },
    },
    'incident-resolve': {
        allowed: ['v', 'op', 'incidentId', 'resolution'],
        validate(raw) {
            if (!isNonEmptyString(raw.incidentId, 64)) return 'incidentId';
            if (raw.resolution !== undefined && !['suppressed', 'combat-victory', 'negotiated'].includes(raw.resolution)) return 'resolution';
            return null;
        },
    },
    'threat-plan': {
        allowed: [
            'v', 'op', 'threatId', 'archetype', 'title', 'omen', 'targetLabel', 'targetLots',
            'severity', 'maxIntel', 'countdownSlots', 'counterIds', 'weaknessText', 'isCombatThreat',
            'clueBank', 'aiGenerated',
        ],
        validate(raw) {
            if (!isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (!['acid_rain', 'deep_freeze', 'zombie_horde', 'mutant_beasts', 'raider_ambush', 'camp_hazard'].includes(raw.archetype)) return 'archetype';
            if (!isNonEmptyString(raw.title, 64)) return 'title';
            if (!isOptionalString(raw.omen, 200)) return 'omen';
            if (!isOptionalString(raw.targetLabel, 80)) return 'targetLabel';
            if (raw.targetLots !== undefined && !isStringArray(raw.targetLots, { min: 0, max: 6 })) return 'targetLots';
            if (raw.severity !== undefined && !isPosInt(raw.severity, 1, 100)) return 'severity';
            if (raw.maxIntel !== undefined && !isPosInt(raw.maxIntel, 1, 9)) return 'maxIntel';
            if (raw.countdownSlots !== undefined && !isPosInt(raw.countdownSlots, 1, 32)) return 'countdownSlots';
            if (raw.counterIds !== undefined && !isStringArray(raw.counterIds, { min: 0, max: 6 })) return 'counterIds';
            if (!isOptionalString(raw.weaknessText, 240)) return 'weaknessText';
            if (raw.isCombatThreat !== undefined && typeof raw.isCombatThreat !== 'boolean') return 'isCombatThreat';
            if (raw.aiGenerated !== undefined && typeof raw.aiGenerated !== 'boolean') return 'aiGenerated';
            if (raw.clueBank !== undefined) {
                if (!Array.isArray(raw.clueBank) || raw.clueBank.length > 9) return 'clueBank';
                for (const c of raw.clueBank) {
                    if (!isPlainObject(c) || !isNonEmptyString(c.text, 220)) return 'clueBank';
                }
            }
            return null;
        },
    },
    'threat-clue': {
        allowed: ['v', 'op', 'threatId', 'channel', 'text', 'sourceName', 'clueKey'],
        validate(raw) {
            if (raw.threatId !== undefined && !isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (!['npc-chat', 'igs-event', 'expedition', 'recon', 'field-trace', 'facility-check'].includes(raw.channel)) return 'channel';
            if (!isOptionalString(raw.text, 220)) return 'text';
            if (!isOptionalString(raw.sourceName, 48)) return 'sourceName';
            if (raw.clueKey !== undefined && !isNonEmptyString(raw.clueKey, 64)) return 'clueKey';
            return null;
        },
    },
    'threat-resolve': {
        allowed: ['v', 'op', 'threatId', 'mode'],
        validate(raw) {
            if (raw.threatId !== undefined && !isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (raw.mode !== undefined && !['check', 'combat-victory', 'combat-defeat'].includes(raw.mode)) return 'mode';
            return null;
        },
    },
    'camp-work-start': {
        allowed: ['v', 'op', 'kind', 'targetId', 'jobId', 'actorName', 'targetSurvivorId'],
        validate(raw) {
            if (!['prep', 'repair', 'recon', 'building-use'].includes(raw.kind)) return 'kind';
            if (!isNonEmptyString(raw.targetId, 96)) return 'targetId';
            if (raw.jobId !== undefined && !isNonEmptyString(raw.jobId, 80)) return 'jobId';
            if (!isOptionalString(raw.actorName, 40)) return 'actorName';
            if (raw.targetSurvivorId !== undefined && !isNonEmptyString(raw.targetSurvivorId, 64)) return 'targetSurvivorId';
            return null;
        },
    },
    'camp-work-complete': {
        allowed: ['v', 'op', 'jobId'],
        validate(raw) {
            if (!isNonEmptyString(raw.jobId, 80)) return 'jobId';
            return null;
        },
    },
    'zone-expand': {
        allowed: ['v', 'op', 'zoneId', 'parentZoneId', 'edge', 'biome', 'name', 'shortName', 'description', 'free'],
        validate(raw) {
            if (!isNonEmptyString(raw.zoneId, 64)) return 'zoneId';
            if (raw.parentZoneId !== undefined && !isNonEmptyString(raw.parentZoneId, 64)) return 'parentZoneId';
            if (raw.edge !== undefined && !['north', 'south', 'east', 'west', 'down', 'up'].includes(raw.edge)) return 'edge';
            if (raw.biome !== undefined && !['yard', 'farm', 'wall', 'gate', 'scrapyard', 'river', 'substation'].includes(raw.biome)) return 'biome';
            if (!isOptionalString(raw.name, 40)) return 'name';
            if (!isOptionalString(raw.shortName, 16)) return 'shortName';
            if (!isOptionalString(raw.description, 160)) return 'description';
            if (raw.free !== undefined && typeof raw.free !== 'boolean') return 'free';
            return null;
        },
    },
    'quest-start': {
        allowed: ['v', 'op', 'archetypeId', 'questId', 'title', 'summary', 'victimName', 'deadlineDays'],
        validate(raw) {
            if (raw.archetypeId !== undefined && !isNonEmptyString(raw.archetypeId, 48)) return 'archetypeId';
            if (raw.questId !== undefined && !isNonEmptyString(raw.questId, 64)) return 'questId';
            if (!isOptionalString(raw.title, 60)) return 'title';
            if (!isOptionalString(raw.summary, 220)) return 'summary';
            if (!isOptionalString(raw.victimName, 32)) return 'victimName';
            if (raw.deadlineDays !== undefined && !isPosInt(raw.deadlineDays, 1, 14)) return 'deadlineDays';
            return null;
        },
    },
    'quest-step': {
        allowed: ['v', 'op', 'questId', 'stepId'],
        validate(raw) {
            if (!isNonEmptyString(raw.questId, 64)) return 'questId';
            if (raw.stepId !== undefined && !isNonEmptyString(raw.stepId, 64)) return 'stepId';
            return null;
        },
    },
    'quest-resolve': {
        allowed: ['v', 'op', 'questId', 'outcome', 'note'],
        validate(raw) {
            if (!isNonEmptyString(raw.questId, 64)) return 'questId';
            if (raw.outcome !== undefined && !['good', 'grim', 'expired'].includes(raw.outcome)) return 'outcome';
            if (!isOptionalString(raw.note, 240)) return 'note';
            return null;
        },
    },
    'homestead-action': {
        allowed: ['v', 'op', 'action', 'targetId', 'itemId'],
        validate(raw) {
            if (![
                'plant', 'water', 'fertilize', 'tarp', 'harvest-crop',
                'stock-pen', 'feed-pen', 'clean-pen', 'guard-pen', 'harvest-pen',
            ].includes(raw.action)) return 'action';
            if (!isNonEmptyString(raw.targetId, 64)) return 'targetId';
            if (raw.itemId !== undefined && !isNonEmptyString(raw.itemId, 64)) return 'itemId';
            return null;
        },
    },
    'building-use': {
        allowed: ['v', 'op', 'lotId', 'actionId', 'targetSurvivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.actionId, 48)) return 'actionId';
            if (raw.targetSurvivorId !== undefined && !isNonEmptyString(raw.targetSurvivorId, 64)) return 'targetSurvivorId';
            return null;
        },
    },
});

export const SUPPORTED_OPS = Object.freeze(Object.keys(OP_SPECS));

export function validateOp(raw) {
    if (!isPlainObject(raw)) {
        return { ok: false, reason: 'invalid-op-object', message: 'op 必须为普通对象。' };
    }
    const version = raw.v;
    if (!Number.isInteger(version) || version < 1) {
        return { ok: false, reason: 'invalid-op-version', message: `op 版本无效：${String(version)}` };
    }
    if (version > OP_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-op-version',
            version,
            message: `遇到未知高版本 op（v=${version}），仅支持 v=${OP_SCHEMA_VERSION}。`,
        };
    }

    const opName = typeof raw.op === 'string' ? raw.op.trim() : '';
    const spec = Object.prototype.hasOwnProperty.call(OP_SPECS, opName) ? OP_SPECS[opName] : null;
    if (!spec) {
        return { ok: false, reason: 'unknown-op', op: opName, message: `未知的 op 类型：${opName || '(空)'}` };
    }

    const allowedSet = new Set(spec.allowed);
    for (const key of Object.keys(raw)) {
        if (!allowedSet.has(key)) {
            return {
                ok: false,
                reason: 'unknown-field',
                op: opName,
                field: key,
                message: `op(${opName}) 包含未授权未知字段：${key}`,
            };
        }
    }

    const badField = spec.validate(raw);
    if (badField) {
        return {
            ok: false,
            reason: 'invalid-field-value',
            op: opName,
            field: badField,
            message: `op(${opName}) 字段 ${badField} 取值非法。`,
        };
    }

    return {
        ok: true,
        value: structuredClone(raw),
    };
}

export function validateOps(ops) {
    if (!Array.isArray(ops)) {
        return { ok: false, valid: [], rejected: [{ index: -1, reason: 'invalid-ops-list', message: 'ops 必须为数组。' }], hasUnsupportedVersion: false };
    }
    const valid = [];
    const rejected = [];
    let hasUnsupportedVersion = false;
    ops.forEach((raw, index) => {
        const res = validateOp(raw);
        if (res.ok) {
            valid.push(res.value);
        } else {
            if (res.reason === 'unsupported-op-version') hasUnsupportedVersion = true;
            rejected.push({ index, raw, ...res });
        }
    });
    return {
        ok: rejected.length === 0,
        valid,
        rejected,
        hasUnsupportedVersion,
    };
}
