// 生存版聊天级存储装配（替代 bootstrap-survival.js 中的 createIgsChatStore）：
// 把 combat ledger、数值日志、属性存储与 points-store 全部切至 createTurnJournalTables，
// 显式开启 zeroLayer: true，且严格不注入 inventory（inventory: null）。

import { createTurnJournalTables } from './turn-journal-tables.js';
import { createPointsStore } from '../data/shujuku/points-store.js';
import { createAttributeStore } from '../scene/stats/attribute-store.js';
import { createAttributeAccess } from '../scene/stats/attribute-access.js';
import { createAttributeIntent } from '../storage/attribute-intent.js';
import { sheetBasesOf, sheetDropsOf } from '../scene/stats/stat-persist.js';
import { createOriginStore } from '../stubs/origin.js';

export function createSurvivalChatStore({
    logicalSource,
    draftsStore,
    api = () => null,
    chatId = () => '',
    chat = () => [],
    userName = () => '',
    sourceFilter = () => undefined,
    storage = null,
    onAttributesConfirmed,
    onAttributesPending,
} = {}) {
    let owner = null;
    let generation = 0;
    let disposed = false;

    function retire() {
        owner?.journalTables?.dispose?.();
        owner = null;
    }

    function get() {
        if (disposed) throw new Error('survival-chat-store-disposed');
        const id = String(chatId() || '');
        const host = api();
        if (owner && (owner.api !== host || owner.chatId !== id)) retire();
        if (owner) return owner;

        const journalTables = createTurnJournalTables(logicalSource, draftsStore);
        const held = {
            api: host,
            chatId: id,
            generation: ++generation,
            client: journalTables.client,
            journalTables,
            zeroLayer: true,
            // 设计第 5 节与计划第 8 节：生存版严格不注入 inventory
            inventory: null,
        };
        owner = held;

        const valid = () => !disposed && owner === held && api() === held.api && String(chatId() || '') === held.chatId && Boolean(id);
        const combatTables = journalTables.subset(['profile', 'ledger', 'attribute']);
        const statsTables = journalTables.subset(['stats']);
        const attrTables = journalTables.subset(['attribute']);
        const pointsTables = journalTables.subset(['points']);

        function readCharacters(options) {
            const raw = combatTables.read(options);
            if (!raw.ok || !Array.isArray(raw.attribute)) return raw;
            const log = statsTables.read();
            if (!log.ok) return log;
            const stats = log.stats || [];
            return { ...raw, sheetBases: sheetBasesOf(stats), baseDrops: new Set(sheetDropsOf(stats).values()) };
        }

        function readAttributesSnapshot(options) {
            const raw = readCharacters(options);
            if (!raw.ok || !Array.isArray(raw.attribute)) return raw;
            return {
                ...raw,
                profile: Array.isArray(raw.profile) ? raw.profile : [],
                ledger: Array.isArray(raw.ledger) ? raw.ledger : [],
                missing: [],
            };
        }

        held.layout = journalTables.layout;
        held.raw = { ...combatTables, read: readCharacters };
        held.stats = statsTables;
        held.statsAccess = {
            get ok() { return true; },
            get reason() { return ''; },
            get version() { return `${held.generation}:${journalTables.client.version()}`; },
            read: (options) => statsTables.read(options),
            invalidate: () => journalTables.client.invalidate(),
            ensure: (options) => statsTables.ensure(options),
            append: (records, options) => statsTables.append('stats', records, options),
            matchesIncomplete: () => false,
            zeroLayer: true,
        };

        held.attributes = attrTables;
        held.attributeStore = createAttributeStore({
            tables: attrTables,
            chatId: id,
            journal: createAttributeIntent(storage, id, { zeroLayer: true }),
            isCurrent: valid,
            onConfirmed: () => onAttributesConfirmed?.(held),
            onPending: () => onAttributesPending?.(held),
            zeroLayer: true,
        });
        held.attributeAccess = createAttributeAccess({
            store: held.attributeStore,
            read: readAttributesSnapshot,
            ensure: (options) => attrTables.ensure(options),
            inventory: null,
            client: journalTables.client,
            chat,
            userName,
            sourceFilter,
            chatId: id,
            zeroLayer: true,
        });

        let pointsTail = Promise.resolve();
        held.withPointsLock = (task) => {
            const run = pointsTail.then(task, task);
            pointsTail = run.catch(() => {});
            return run;
        };
        held.origin = createOriginStore();
        held.points = createPointsStore({ tables: pointsTables, kind: 'points', chat, chatId });
        return held;
    }

    return {
        get,
        reset: retire,
        dispose() {
            disposed = true;
            retire();
        },
    };
}
