import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html = readFileSync('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html', 'utf8');
const avatar = '灰烬纪元.png';

function mount(t, { enabled = [], reload, snapshot } = {}) {
    const script = { enabled: { characters: enabled }, popuped: { characters: [avatar] } };
    const ctx = {
        characterId: 0, characters: [{ avatar }],
        extensionSettings: { tavern_helper: { script } },
        saveSettingsDebounced: t.mock.fn(),
    };
    const dom = new JSDOM(html, {
        url: 'http://localhost/', runScripts: 'dangerously',
        beforeParse(win) {
            win.HTMLCanvasElement.prototype.getContext = () => null;
            const host = reload ? { document: win.document, location: { reload } } : win;
            if (reload) Object.defineProperty(win, 'parent', { value: host });
            host.SillyTavern = { getContext: () => ctx };
            if (snapshot) host.AutoCardUpdaterAPI = { zeroLayer: { getSnapshot: snapshot } };
        },
    });
    t.after(() => dom.window.close());
    return { win: dom.window, ctx, script, byId: id => dom.window.document.getElementById(id) };
}

test('本卡未授权：轮询期间显示手动路径，不盖宿主弹窗、不锁按钮，刷新只调用宿主', async t => {
    const reload = t.mock.fn();
    const { byId, ctx, script } = mount(t, { enabled: ['他人.png'], reload });
    assert.equal(byId('igs-survival-boot-overlay'), null);
    await setTimeout(320);
    assert.equal(byId('scriptAuth').hidden, false);
    assert.match(byId('scriptAuth').textContent, /本卡的运行环境（数据库与游戏引擎）需要授权酒馆助手运行角色脚本/);
    assert.match(byId('scriptAuth').textContent, /酒馆助手 → 脚本库 → 角色脚本/);
    assert.equal(byId('scriptAuthRefresh').textContent, '我已手动开启，刷新');
    assert.equal(byId('igs-survival-boot-overlay'), null);
    assert.equal(byId('startBtn').disabled, false);
    assert.equal(byId('setupSection').classList.contains('surv-hidden'), true);
    assert.equal(byId('scriptAuthRefresh').disabled, false);
    byId('scriptAuthRefresh').click();
    assert.equal(reload.mock.callCount(), 1);
    assert.equal(ctx.saveSettingsDebounced.mock.callCount(), 0);
    assert.deepEqual(script, { enabled: { characters: ['他人.png'] }, popuped: { characters: [avatar] } });
});

test('手动路径：宿主拒绝刷新时显示原因并保留操作指引', async t => {
    const { byId } = mount(t, { reload() { throw new Error('宿主拒绝刷新'); } });
    byId('scriptAuthRefresh').click();
    await setImmediate();
    assert.equal(byId('scriptAuthError').textContent, '刷新失败：宿主拒绝刷新');
    assert.match(byId('scriptAuth').textContent, /酒馆助手 → 脚本库 → 角色脚本/);
    assert.equal(byId('scriptAuth').hidden, false);
});

test('已授权：没有数据库时仍挂载宿主遮罩并锁定开始按钮', async t => {
    const { byId } = mount(t, { enabled: [avatar] });
    await setImmediate();
    assert.equal(byId('scriptAuth').hidden, true);
    assert.ok(byId('igs-survival-boot-overlay'));
    assert.equal(byId('startBtn').disabled, true);
});

test('旧版授权只记录角色名：数据库未挂载时正常显示加载遮罩', async t => {
    const { byId } = mount(t, { enabled: ['灰烬纪元'] });
    await setImmediate();
    assert.equal(byId('scriptAuth').hidden, true);
    assert.ok(byId('igs-survival-boot-overlay'));
    assert.equal(byId('startBtn').disabled, true);
});

test('数据库已挂载：授权列表尚未同步也不阻断开局', async t => {
    const snapshot = async () => ({ ok: true, value: { status: 'published', turns: [] } });
    const { byId } = mount(t, { snapshot });
    await setImmediate();
    assert.equal(byId('scriptAuth').hidden, true);
    assert.equal(byId('zlBadge').textContent, 'ARCHIVE // READY');
});

test('宿主原生询问窗确认后重新读取授权，放行正常开局', async t => {
    const snapshot = t.mock.fn(async () => ({ ok: true, value: { status: 'published', turns: [] } }));
    const { byId, ctx, win } = mount(t);
    win.IGS = { openWelcome: t.mock.fn() };
    await setImmediate();
    assert.equal(byId('scriptAuth').hidden, false);
    ctx.extensionSettings.tavern_helper = { script: { enabled: { characters: [avatar] } } };
    await setTimeout(320);
    assert.equal(byId('scriptAuth').hidden, true);
    assert.ok(byId('igs-survival-boot-overlay'));
    win.AutoCardUpdaterAPI = { zeroLayer: { getSnapshot: snapshot } };
    await setTimeout(320);
    assert.equal(byId('scriptAuth').hidden, true);
    assert.equal(byId('setupSection').classList.contains('surv-hidden'), false);
    byId('startBtn').click();
    await setImmediate();
    assert.equal(win.IGS.openWelcome.mock.callCount(), 1);
});

for (const status of ['recovery-required', 'snapshot-error']) {
    test(`已授权：${status} 不误判为缺少授权`, async t => {
        const recovery = status === 'recovery-required';
        const snapshot = async () => recovery ? { ok: true, value: { status } } : { ok: false, error: { code: status } };
        const { byId } = mount(t, { enabled: [avatar], snapshot });
        await setImmediate();
        assert.equal(byId('scriptAuth').hidden, true);
        assert.equal(byId('zlBadge').textContent, recovery ? 'ARCHIVE // RECOVERY' : 'ARCHIVE // PENDING');
        assert.equal(byId('recoverBtn').classList.contains('surv-hidden'), !recovery);
    });
}
