import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { BOUND_DB_SCRIPT_ID, BOUND_DB_SCRIPT_NAME, ensureLatestDatabasePlugin } from '../src/survival/db-plugin-guard.js';

const igsLoader = readFileSync(new URL('../../loader/igs-survival-loader.js', import.meta.url), 'utf8');
const dbLoader = readFileSync(new URL('../../loader/shujuku-latest-loader.js', import.meta.url), 'utf8');
const script = (id, name, enabled = true) => ({ type: 'script', id, name, enabled });
const bound = (enabled = false) => script(BOUND_DB_SCRIPT_ID, BOUND_DB_SCRIPT_NAME, enabled);

// 两个角色脚本各自在 iframe 内运行；替代镜像、宿主脚本树和时钟，保留真实的加载、轮询和遮罩。
async function boot(t, { character = [bound()], global = [], preset = [], run, host = {}, helper } = {}) {
    const { window: win } = new JSDOM('<iframe></iframe><iframe></iframe>', {
        url: 'http://localhost/', runScripts: 'outside-only',
    });
    t.after(() => win.close());
    const [igs, db] = [win.frames[0], win.frames[1]];
    const doc = win.document;
    const trees = { character, global, preset };
    const writes = [];
    const timers = new Map();
    let now = 0;
    for (const frame of [igs, db]) {
        frame.Date.now = () => now;
        frame.setTimeout = (fn, delay) => { timers.set(fn, now + delay); return fn; };
        frame.clearTimeout = fn => timers.delete(fn);
    }
    const advance = async ms => {
        const end = now + ms;
        while (timers.size && Math.min(...timers.values()) <= end) {
            now = Math.min(...timers.values());
            for (const [fn, at] of timers) {
                if (at === now) { timers.delete(fn); fn(); }
            }
            await setImmediate();
        }
        now = end;
    };
    win.HTMLCanvasElement.prototype.getContext = () => null;
    win.Function = () => async () => ({
        bootstrapSurvivalIGS() {
            win.IGS = {
                prepareBootReadiness: () => ({ ok: true }),
                openWelcome: () => doc.body.insertAdjacentHTML('beforeend', '<div id="igs-survival-welcome" data-open="1"></div>'),
            };
        },
    });
    Object.assign(win, host);
    win.TavernHelper = helper === null ? undefined : {
        getScriptTrees: ({ type }) => structuredClone(trees[type]),
        updateScriptTreesWith(fn, { type }) {
            const wasEnabled = trees.character.some(s => s.id === BOUND_DB_SCRIPT_ID && s.enabled);
            trees[type] = fn(structuredClone(trees[type]));
            writes.push(type);
            if (type === 'character' && !wasEnabled && trees.character.some(s => s.id === BOUND_DB_SCRIPT_ID && s.enabled)) {
                run?.(win, db);
            }
            return structuredClone(trees[type]);
        },
        ...helper,
    };
    igs.eval(igsLoader);
    doc.getElementById('igs-survival-loader-css').onload();
    await setImmediate();
    return {
        win, trees, writes, advance, timers, state: win.__IGS_SURVIVAL_LOADER__,
        assertReload(message) {
            assert.match(doc.querySelector('[data-boot-stage]').textContent, message);
            assert.equal(doc.querySelector('[data-boot-actions]').dataset.show, '1');
            assert.ok(doc.querySelector('[data-boot-reload]'));
            assert.equal(win.IGS, undefined);
            assert.equal(win.__IGS_SURVIVAL_LOADER__.loading, false);
            assert.equal(timers.size, 0);
        },
    };
}

test('已有 API：无需一次轮询或脚本写入即可进入欢迎页', async t => {
    const b = await boot(t, { host: { AutoCardUpdaterAPI: {} } });
    assert.equal(b.state.stage, '就绪');
    assert.deepEqual(b.writes, []);
    assert.equal(b.timers.size, 0);
});

test('默认关闭：只启用随卡脚本，先停用旧全局、预设及角色数据库，不碰其他脚本', async t => {
    const b = await boot(t, {
        global: [script('g', '奶·数据库'), script('other', '其他脚本')],
        preset: [{ type: 'folder', scripts: [script('p', 'ACU_Star-Database')] }],
        character: [script('old', 'AutoCardUpdater'), { type: 'folder', scripts: [bound()] }],
    });
    await b.advance(4000);
    assert.deepEqual(b.writes, ['global', 'preset', 'character']);
    assert.equal(b.trees.global[0].enabled, false);
    assert.equal(b.trees.global[1].enabled, true);
    assert.equal(b.trees.preset[0].scripts[0].enabled, false);
    assert.equal(b.trees.character[0].enabled, false);
    assert.equal(b.trees.character[1].scripts[0].enabled, true);
    b.win.AutoCardUpdaterAPI = {};
    await b.advance(200);
    assert.equal(b.state.stage, '就绪');
});

test('宿主重分配 id 后按名称匹配', async t => {
    const b = await boot(t, { character: [script('old', 'shujuku'), script('uuid', BOUND_DB_SCRIPT_NAME, false)] });
    await b.advance(4000);
    assert.deepEqual(b.trees.character.map(s => s.enabled), [false, true]);
});

test('欢迎页守卫不得重新启用排在随卡脚本之前的旧版', async t => {
    const b = await boot(t, { character: [script('old', 'shujuku'), bound()] });
    await b.advance(4000);
    assert.deepEqual(b.trees.character.map(s => s.enabled), [false, true]);
    const result = await ensureLatestDatabasePlugin(b.win);
    assert.equal(result.mode, 'bound-script');
    assert.deepEqual(b.trees.character.map(s => s.enabled), [false, true]);
});

for (const enabled of [false, true]) {
    test(`${enabled ? '已启用未运行' : '首次启用'}：宿主启动脚本后立即继续`, async t => {
        const b = await boot(t, { character: [bound(enabled)], run(win) { win.AutoCardUpdaterAPI = {}; } });
        await b.advance(4000);
        assert.equal(b.state.stage, '就绪');
        assert.deepEqual(b.writes, enabled ? ['character', 'character'] : ['character']);
    });
    test(`${enabled ? '已启用未运行' : '首次启用'}：宿主未执行，8 秒后提示刷新并结束轮询`, async t => {
        const b = await boot(t, { character: [bound(enabled)] });
        await b.advance(12000);
        assert.equal(b.trees.character[0].enabled, true);
        b.assertReload(/已启用随卡数据库，请刷新页面/);
    });
}

for (const [reason, options, message] of [
    ['无酒馆助手', { helper: null }, /酒馆助手/],
    ['找不到随卡脚本', { character: [] }, /未找到随卡数据库/],
    ['写入异常', { helper: { updateScriptTreesWith() { throw Error('write-error'); } } }, /启用随卡数据库失败/],
    ['写入无响应', { helper: { updateScriptTreesWith: () => new Promise(() => {}) } }, /超时/],
]) {
    test(`${reason}：明确提示并结束轮询`, async t => {
        const b = await boot(t, options);
        await b.advance(15000);
        b.assertReload(message);
    });
}

test('IGS 持有遮罩时随卡 loader 网络失败仍显示失败和刷新按钮', async t => {
    const b = await boot(t, { run(win, db) {
        win.ACU_SHUJUKU_URL = 'http://localhost/db.js';
        db.fetch = async () => ({ ok: false, status: 503 });
        db.eval(dbLoader);
    } });
    await b.advance(4000);
    assert.equal(b.win.__ACU_BOUND_SHUJUKU_LOADER__.error, 'HTTP 503');
    b.assertReload(/数据库加载失败.*刷新/);
});

test('随卡 loader 正在下载时不重启；若 loading 一直不结束则超时提示', async t => {
    const b = await boot(t, { host: { __ACU_BOUND_SHUJUKU_LOADER__: { loading: true, stage: '下载中' } } });
    await b.advance(12000);
    assert.equal(b.state.stage, '下载中');
    await b.advance(200000);
    assert.deepEqual(b.writes, []);
    b.assertReload(/超时.*刷新/);
});

for (const mount of [true, false]) {
    test(`随卡 loader 触发 onload 后${mount ? '已挂载才启动' : '无 API 不得误报就绪'}`, async t => {
        const b = await boot(t, { run(win, db) {
            win.ACU_SHUJUKU_URL = 'http://localhost/db.js';
            db.fetch = async () => ({ ok: true, text: async () => ' '.repeat(1200) });
            db.URL.createObjectURL = () => 'blob:test';
            db.URL.revokeObjectURL = () => {};
            db.document.head.appendChild = el => {
                if (mount) win.AutoCardUpdaterAPI = {};
                el.onload();
            };
            db.eval(dbLoader);
        } });
        await b.advance(10000);
        const state = b.win.__ACU_BOUND_SHUJUKU_LOADER__;
        if (mount) {
            assert.equal(state.loaded, true);
            assert.equal(b.state.stage, '就绪');
        } else {
            assert.match(state.error, /挂载超时/);
            b.assertReload(/数据库加载失败.*刷新/);
        }
    });
}

test('旧 iframe 离场时不清除新实例的 loading', async t => {
    const b = await boot(t, { run(win, db) {
        win.ACU_SHUJUKU_URL = 'http://localhost/db.js';
        db.fetch = () => new Promise(() => {});
        db.eval(dbLoader);
    } });
    await b.advance(4000);
    const db = b.win.frames[1];
    assert.equal(b.win.__ACU_BOUND_SHUJUKU_LOADER__.loading, true);
    db.dispatchEvent(new db.Event('pagehide'));
    assert.ok(!b.win.__ACU_BOUND_SHUJUKU_LOADER__?.loading);
    b.win.__ACU_BOUND_SHUJUKU_LOADER__ = { loading: true };
    db.dispatchEvent(new db.Event('unload'));
    assert.equal(b.win.__ACU_BOUND_SHUJUKU_LOADER__.loading, true);
});
