import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const loader = readFileSync(new URL('../../loader/igs-survival-loader.js', import.meta.url), 'utf8');
const key = 'igs:survival:adopted-runtime';
const cardId = 'igs-survival-runtime-update';
const bundled = { version: '0.47.0', ref: loader.match(/const RUNTIME_REF = '([^']+)'/)[1] };
const adopted = { version: '0.49.0', ref: 'ab'.repeat(20) };
const latest = { ...adopted, notes: '营地时钟与事件', reimport: false };
const response = pointer => ({ ok: true, json: async () => pointer });

// 在子窗口执行完整 IIFE。父窗口替身记录真实的模块导入地址，不改 loader 的启动和更新逻辑。
async function boot(t, { saved, version = bundled.version, base, raw = false, fetch = () => response(latest) } = {}) {
    const { window: win } = new JSDOM('<iframe></iframe>', { url: 'http://localhost/', runScripts: 'outside-only' });
    t.after(() => win.close());
    const frame = win.frames[0];
    const doc = win.document;
    const requests = [], imports = [], writes = [], reloads = [];
    const timers = new Map();
    const storage = new Map([[key, typeof saved === 'string' ? saved : JSON.stringify(saved)]]);
    const record = () => JSON.parse(storage.get(key) ?? 'null');
    const css = () => doc.getElementById('igs-survival-loader-css');
    const card = () => doc.getElementById(cardId);
    const buttons = () => [...doc.querySelectorAll(`#${cardId} button`)];
    frame.setTimeout = (fn, delay) => { timers.set(fn, delay); return fn; };
    frame.clearTimeout = fn => timers.delete(fn);
    frame.console.warn = () => {};
    win.URL.createObjectURL = () => 'blob:test';
    const host = {
        __IGS_SURVIVAL_BOOT_UI__: { version: 5, acquire() {}, update() {}, finish() {}, fail() {} },
        URL: win.URL, Blob: win.Blob, AbortController: win.AbortController,
        document: doc, IGS_SURVIVAL_BASE_URL: base, AutoCardUpdaterAPI: {},
        location: { reload: () => reloads.push(record()) },
        localStorage: {
            getItem: k => storage.get(k) ?? null,
            setItem(k, value) {
                storage.set(k, value);
                if (k === key) writes.push(record());
            },
        },
        Function: () => async url => {
            imports.push(url);
            if (raw && !url.startsWith('blob:')) throw Error('mirror offline');
            return { bootstrapSurvivalIGS() {
                host.IGS = {
                    runtimeMode: 'survival', prepareBootReadiness: () => ({ ok: true }),
                    openWelcome: () => doc.body.insertAdjacentHTML('beforeend', '<div id="igs-survival-welcome" data-open="1"></div>'),
                };
            } };
        },
        async fetch(url, { signal }) {
            if (!url.includes('latest.json')) {
                imports.push(url);
                return { ok: true, text: async () => ' '.repeat(1200) };
            }
            requests.push({ url, signal, js: imports[0], css: css()?.href });
            return fetch(url, signal);
        },
    };
    Object.defineProperty(frame, 'parent', { value: host });
    const start = () => frame.eval(loader.replace(/const RUNTIME_VERSION = '[^']+'/, `const RUNTIME_VERSION = '${version}'`));
    start();
    const stylesheet = css().href;
    css().onload();
    await setImmediate();
    assert.equal(host.__IGS_SURVIVAL_LOADER__.stage, '就绪');
    return { frame, doc, host, start, requests, imports, stylesheet, record, writes, reloads, timers, card, buttons };
}

test('先启动卡内 JS 和 CSS，首个有效指针才提示；更新先写入再刷新，下次两类源都用新 ref', async t => {
    const pending = Promise.withResolvers();
    const b = await boot(t, { fetch: url => url.includes('@main') ? pending.promise : response({ ...latest, ref: 'invalid' }) });
    assert.equal(b.card(), null);
    assert.equal(b.requests.length, 2);
    assert.match(b.requests[0].url, /^https:\/\/[^/]+\/https:\/\/raw\.githubusercontent\.com\/AlbusKen\/igs-survival-runtime\/main\/latest\.json\?t=\d+$/);
    assert.match(b.requests[1].url, /^https:\/\/cdn\.jsdelivr\.net\/gh\/AlbusKen\/igs-survival-runtime@main\/latest\.json\?t=\d+$/);
    for (const { js, css } of b.requests) {
        assert.ok(js.endsWith(`@${bundled.ref}/igs-survival.bundle.js`));
        assert.ok(css.endsWith(`@${bundled.ref}/igs-survival.bundle.css`));
    }
    pending.resolve(response(latest));
    await setImmediate();
    assert.ok(b.requests.every(r => r.signal.aborted));
    assert.equal(b.card().querySelector('span').textContent, `发现新版本 ${latest.version} · ${latest.notes}`);
    assert.deepEqual(b.buttons().map(el => el.textContent), ['更新', '稍后']);
    assert.deepEqual(b.writes, [bundled]);
    b.buttons()[0].click();
    assert.deepEqual(b.writes, [bundled, adopted]);
    assert.deepEqual(b.reloads, [adopted]);
    const next = await boot(t, { saved: b.record(), raw: true });
    assert.ok(next.stylesheet.includes(`@${adopted.ref}/`));
    assert.ok(next.imports[0].includes(`@${adopted.ref}/`));
    assert.ok(next.imports.some(url => url.includes(`raw.githubusercontent.com/AlbusKen/igs-survival-runtime/${adopted.ref}/`)));
    assert.equal(next.card(), null);
    assert.deepEqual(next.writes, []);
});

test('稍后只关闭，下次仍提示；重复加载不叠卡，离场清除', async t => {
    const b = await boot(t);
    b.buttons()[1].click();
    assert.equal(b.card(), null);
    assert.deepEqual(b.writes, [bundled]);
    assert.deepEqual(b.reloads, []);
    const next = await boot(t, { saved: b.record() });
    next.start();
    await setImmediate();
    assert.equal(next.doc.querySelectorAll(`#${cardId}`).length, 1);
    next.frame.dispatchEvent(new next.frame.Event('pagehide'));
    assert.equal(next.card(), null);
});

test('首个有效结果即使不更新也中止另一请求，离场后忽略在途结果', async t => {
    const pending = Promise.withResolvers();
    const first = await boot(t, { fetch: url => url.includes('@main') ? pending.promise : response({ ...latest, ...bundled }) });
    assert.equal(first.requests[1].signal.aborted, true);
    const leaving = await boot(t, { fetch: () => pending.promise });
    leaving.frame.dispatchEvent(new leaving.frame.Event('pagehide'));
    assert.ok(leaving.requests.every(r => r.signal.aborted));
    pending.resolve(response(latest));
    await setImmediate();
    assert.equal(first.card(), null);
    assert.equal(leaving.card(), null);
});

test('网络与 HTTP 全失败仍就绪，不提示、不改记录', async t => {
    const b = await boot(t, { saved: adopted, fetch(url) {
        if (url.includes('@main')) return { ...response({ ...latest, version: '1.0.0' }), ok: false, status: 503 };
        throw Error('offline');
    } });
    assert.equal(b.requests.length, 2);
    assert.equal(b.card(), null);
    assert.deepEqual(b.writes, []);
    assert.equal(b.timers.size, 0);
});

test('指针挂起不阻塞启动，3 秒总超时撤销请求并丢弃迟到结果', async t => {
    const pending = Promise.withResolvers();
    const b = await boot(t, { fetch: () => pending.promise });
    assert.deepEqual([...b.timers.values()], [3000]);
    assert.equal(b.requests.length, 2);
    assert.ok(b.requests.every(r => !r.signal.aborted));
    b.timers.keys().next().value();
    await setImmediate();
    assert.ok(b.requests.every(r => r.signal.aborted));
    pending.resolve(response(latest));
    await setImmediate();
    assert.equal(b.card(), null);
    assert.deepEqual(b.writes, [bundled]);
});

test('无效版本、ref、说明、重导标记及非法 JSON 静默忽略', async t => {
    for (const invalid of [{ version: '1.0' }, { version: ['1.0.0'] }, { ref: 'A'.repeat(40) },
        { ref: 'a'.repeat(39) }, { notes: '字'.repeat(121) }, { notes: 1 }, { reimport: 'false' }]) {
        const b = await boot(t, { fetch: url => url.includes('@main') ? response({ ...latest, ...invalid })
            : { ok: true, json: () => JSON.parse('bad') } });
        assert.equal(b.card(), null, JSON.stringify(invalid));
        assert.deepEqual(b.writes, [bundled]);
    }
});

test('需重新导入时只有知道了，关闭不写版本也不刷新', async t => {
    const b = await boot(t, { fetch: () => response({ ...latest, reimport: true }) });
    assert.equal(b.card().querySelector('span').textContent, `${latest.version} 改动了角色卡内容，请重新导入角色卡`);
    assert.deepEqual(b.buttons().map(el => el.textContent), ['知道了']);
    b.buttons()[0].click();
    assert.equal(b.card(), null);
    assert.deepEqual(b.writes, [bundled]);
    assert.deepEqual(b.reloads, []);
});

test('0.50.0 新卡覆盖 0.49.0，0.48.0 旧卡保留 0.49.0，低版本不提示', async t => {
    for (const version of ['0.50.0', '0.48.0']) {
        const b = await boot(t, { version, saved: adopted });
        const expected = version === '0.50.0' ? { ...bundled, version } : adopted;
        assert.deepEqual(b.record(), expected);
        assert.ok(b.imports[0].includes(`@${expected.ref}/`));
        assert.equal(b.card(), null);
    }
});

test('损坏或同版本不同 ref 的本地记录由卡内指针覆盖', async t => {
    for (const saved of ['{', latest, { ...adopted, ref: '../main' }, { ...adopted, version: 'v1' }, { ...adopted, version: bundled.version }]) {
        const b = await boot(t, { saved });
        assert.deepEqual(b.writes, [bundled]);
        assert.ok(b.imports[0].includes(`@${bundled.ref}/`));
    }
});

test('版本按数字分段比较，120 字说明只按纯文本展示', async t => {
    const notes = '<img>'.padEnd(120, '字');
    const b = await boot(t, { version: '0.49.9', fetch: () => response({ ...latest, version: '0.49.10', notes }) });
    assert.ok(b.card().querySelector('span').textContent.endsWith(notes));
    assert.equal(b.card().querySelector('img'), null);
    b.host.localStorage.setItem = () => { throw Error('denied'); };
    b.buttons()[0].click();
    assert.deepEqual(b.reloads, []);
});

test('本地 BASE_URL 不检查更新、不触碰已采用版本', async t => {
    const b = await boot(t, { base: 'http://localhost:8000/custom/', saved: adopted });
    assert.deepEqual(b.imports, ['http://localhost:8000/custom/igs-survival.bundle.js']);
    assert.equal(b.stylesheet, 'http://localhost:8000/custom/igs-survival.bundle.css');
    assert.deepEqual(b.requests, []);
    assert.deepEqual(b.writes, []);
});
