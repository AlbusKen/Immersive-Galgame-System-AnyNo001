import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const wtRoot = 'D:/VS项目/漫画预设/integrations/igs-wt-integ';
const appRoot = path.join(wtRoot, 'app');
const outDir = path.join(appRoot, 'preview', 'shots', 'p6-art');
fs.mkdirSync(outDir, { recursive: true });

const modUrl = (rel) => pathToFileURL(path.join(appRoot, rel)).href;
const { JSDOM } = await import(modUrl('node_modules/jsdom/lib/api.js'));

const { createCampPanel, resolveDestinationBgSpec } = await import(modUrl('src/visual/survival/camp-panel.js'));
const { CAMP_PANEL_CSS } = await import(modUrl('src/visual/survival/camp-panel-style.js'));
const { createSurvivalIgsHud, getSurvivalHudCss } = await import(modUrl('src/visual/survival/survival-igs-hud.js'));
const { getOutcomeIllustrationSpec } = await import(modUrl('src/visual/survival/camp-panel-icons.js'));
const { buildSampleSurvivalConfig } = await import(modUrl('src/survival/config/schema.js'));
const { replayJournal } = await import(modUrl('src/survival/turn-journal/replay.js'));
const { formatTurnBlock } = await import(modUrl('src/survival/turn-journal/block.js'));

function makeTurn(turnIndex, ops, extra = {}) {
    const res = formatTurnBlock({
        batchId: `b_p6_art_${turnIndex}`,
        ops,
        brief: '第 4 天，灰脊哨所据点运转正常。',
    });
    return {
        ordinal: turnIndex,
        input: `开局\n${res.block}`,
        body: '[igs-scene:旧砖窑内院|清晨|微风]',
        ...extra,
    };
}

function rewriteAssetUrlsToLocal(html) {
    // 将 file:///.../app/assets/... 改写为 /assets/...
    return html.replace(/file:\/\/\/[^"'\s)]*?\/app\/(assets\/[^"'\s)]+)/gi, '/$1');
}

function buildBaseCampState() {
    const cfg = buildSampleSurvivalConfig();
    const st = replayJournal([
        makeTurn(1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p6-art-preview' },
            { v: 1, op: 'camp-establish', name: '灰脊哨所', terrain: 'brick_kiln' },
            { v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' },
        ]),
    ], cfg);
    st.camp = st.camp || {};
    st.camp.established = true;
    st.camp.name = st.camp.name || '灰脊哨所';
    st.camp.onboarding = { ...(st.camp.onboarding || {}), completed: true, step: 6, skipped: true };
    st.clock = st.clock || { day: 4, slot: 1 };
    st.clock.day = 4;
    // 注入一处 bgColdNight（cold_bunker）已发现区域，确保探索目的地页展示 bgColdNight 卡片
    st.regions = st.regions || { byId: {}, discoveredOrder: [], unlockedRings: [1, 2] };
    st.regions.byId = st.regions.byId || {};
    st.regions.discoveredOrder = Array.isArray(st.regions.discoveredOrder) ? st.regions.discoveredOrder : [];
    st.regions.unlockedRings = [1, 2];
    st.regions.byId.reg_r2_cold_bunker = {
        id: 'reg_r2_cold_bunker',
        name: '北岭寒夜冻土避难所',
        ring: 1,
        biome: 'cold_bunker',
        bgKey: 'bgColdNight',
        danger: 'medium',
        travelSlots: 2,
        description: '半埋在霜雪山脊下的旧民防冷库，保温门尚完好，传闻存有封冻罐头与耐寒药品。',
        rumor: '夜风灌入通风井时会发出哨音，但内室仍有余温可避风。',
        landmarks: ['半埋钢闸门', '地下冷库主室', '备用柴油机组'],
        traitIds: ['medical_cache'],
        progress: 25,
        firstExploreBonusAvailable: true,
        discoveredDay: 2,
        unlocked: true,
        discovered: true,
    };
    st.regions.discovered = [...(st.regions.discovered || []), st.regions.byId.reg_r2_cold_bunker];
    if (!st.regions.discoveredOrder.includes('reg_r2_cold_bunker')) {
        st.regions.discoveredOrder.unshift('reg_r2_cold_bunker');
    }
    return { cfg, st };
}

async function renderCampOutcomeHtml(modalPayload) {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1/' });
    const win = dom.window;
    const { cfg, st: state } = buildBaseCampState();
    const view = {
        ok: true,
        config: cfg,
        scope: { chatId: 'preview-chat', sessionId: 'p6-art' },
        preview: state,
        authoritative: state,
        snapshot: { status: 'published', turns: [] },
        pendingItems: [],
    };
    const panel = createCampPanel({
        global: win,
        replayCampWithDrafts: async () => view,
    });
    await panel.open({ primaryMode: true });
    const art = getOutcomeIllustrationSpec({
        kind: modalPayload.kind || 'event',
        archetype: modalPayload.archetype || '',
        title: `${modalPayload.title || ''} ${modalPayload.outcomeText || ''}`,
    });
    panel.showEventOutcomeModal({
        ...modalPayload,
        imageUrl: art.url,
        imagePosition: art.focalPos,
    });
    const modalEl = win.document.querySelector('[data-camp-event-outcome-modal="1"] .igs-camp-outcome-modal');
    if (!modalEl) throw new Error(`Camp outcome modal did not render for ${modalPayload.title}`);
    const html = rewriteAssetUrlsToLocal(modalEl.outerHTML);
    panel.destroy();
    dom.window.close();
    return { html, art };
}

async function renderHudOutcomeHtml(modalPayload) {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1/' });
    const win = dom.window;
    const hud = createSurvivalIgsHud({
        global: win,
        document: win.document,
    });
    const art = getOutcomeIllustrationSpec({
        kind: modalPayload.kind || 'event',
        archetype: modalPayload.archetype || '',
        title: `${modalPayload.title || ''} ${modalPayload.outcomeText || ''}`,
    });
    hud.showOutcomeModal({
        ...modalPayload,
        imageUrl: art.url,
        imagePosition: art.focalPos,
    });
    const modalEl = win.document.querySelector('[data-sh-outcome-modal="1"] .igs-sh-outcome-modal');
    if (!modalEl) throw new Error(`HUD outcome modal did not render for ${modalPayload.title}`);
    const html = rewriteAssetUrlsToLocal(modalEl.outerHTML);
    hud.destroy();
    dom.window.close();
    return { html, art };
}

async function renderExpeditionPageHtml() {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1/' });
    const win = dom.window;
    const { cfg, st: state } = buildBaseCampState();
    const view = {
        ok: true,
        config: cfg,
        scope: { chatId: 'preview-chat', sessionId: 'p6-art' },
        preview: state,
        authoritative: state,
        snapshot: { status: 'published', turns: [] },
        pendingItems: [],
    };
    const panel = createCampPanel({
        global: win,
        replayCampWithDrafts: async () => view,
    });
    await panel.open({ primaryMode: true });
    const expTab = win.document.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]');
    if (expTab) expTab.click();
    const destGrid = win.document.querySelector('.igs-camp-dest-grid') || win.document.querySelector('[data-dest-card]')?.parentElement;
    const bodyEl = win.document.querySelector('.igs-camp-body');
    const coldCard = win.document.querySelector('[data-dest-card="reg_r2_cold_bunker"]');
    if (!coldCard) throw new Error('Expedition page did not render reg_r2_cold_bunker card');
    const coldImg = coldCard.querySelector('.igs-camp-dest-img');
    const coldSpec = resolveDestinationBgSpec(state.regions.byId.reg_r2_cold_bunker);
    // 收集所有探索目的地卡片 HTML（把 cold_bunker 排第一方便一眼对比）
    const allCards = [...win.document.querySelectorAll('.igs-camp-dest-card')];
    const ordered = [
        ...allCards.filter((el) => el.getAttribute('data-dest-card') === 'reg_r2_cold_bunker'),
        ...allCards.filter((el) => el.getAttribute('data-dest-card') !== 'reg_r2_cold_bunker'),
    ];
    const gridHtml = `<div class="igs-camp-dest-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;">${ordered.map((el) => el.outerHTML).join('')}</div>`;
    const html = rewriteAssetUrlsToLocal(gridHtml);
    const meta = {
        coldImgSrc: coldImg?.getAttribute('src') || '',
        coldImgPos: coldImg?.getAttribute('style') || '',
        resolvedUrl: coldSpec.url,
        resolvedFocalPos: coldSpec.focalPos,
        cardCount: ordered.length,
    };
    panel.destroy();
    dom.window.close();
    return { html, meta };
}

const scenes = [
    {
        id: '01-outcome-camp-general',
        kind: 'camp-modal',
        title: '营地通用兜底 · outcome-camp-general',
   expectedFile: 'outcome-camp-general.webp',
        expectedPos: '50% 60%',
        viewport: [720, 620],
        payload: {
            kind: 'event',
            title: '火塘夜话 · 营地常规整备',
            badgeLabel: '处置落定',
            badgeTone: 'good',
            subtitle: '日常调度 · 营地休整',
            outcomeText: '众人围在砖窑火塘边核对完明日轮班表，紧绷的神经舒缓了不少，士气稳步回升。',
            detailLines: ['留守同伴默契提升，巡夜交接顺畅', '未触发额外损耗，营地秩序平稳'],
            chips: [{ label: '营地士气 +4', tone: 'good' }, { label: '全员好感 +3', tone: 'good' }],
        },
    },
    {
        id: '02-outcome-cold-snap',
        kind: 'camp-modal',
        title: '寒潮压境 · outcome-cold-snap (50% 75% 白字可读性重点检查)',
        expectedFile: 'outcome-cold-snap.webp',
        expectedPos: '50% 75%',
        checkContrast: true,
        viewport: [720, 620],
        payload: {
            kind: 'threat',
            archetype: 'deep_freeze',
            title: '极夜寒潮过境 · 暖棚保卫战',
            badgeLabel: '安然度过',
            badgeTone: 'good',
            subtitle: '提前蓄柴加固 · 压境危机落幕',
            outcomeText: '凛冽寒潮卷着暴雪呼啸过境，提前加固的防风挡板与满负荷运转的火塘稳稳守住了室内温度。',
            detailLines: ['本场结算：木材 -4、营地士气 +5', '设施状况：营地所有建筑安然无恙'],
            chips: [{ label: '木材 -4', tone: 'accent' }, { label: '营地士气 +5', tone: 'good' }],
        },
    },
    {
        id: '03-outcome-raid-clash',
        kind: 'camp-modal',
        title: '掠夺袭击 · outcome-raid-clash',
        expectedFile: 'outcome-raid-clash.webp',
        expectedPos: '50% 60%',
        viewport: [720, 620],
        payload: {
            kind: 'raid',
            archetype: 'raider_ambush',
            title: '铁锈帮夜袭 · 外围防线反击',
            badgeLabel: '击退来袭',
            badgeTone: 'good',
            subtitle: '亲率迎战 · 营地袭防战报',
            outcomeText: '营地依托现有防线稳稳挡住了「铁锈帮夜袭」，掠夺者丢下零散补给仓皇退回荒原。',
            detailLines: ['本场结算：废铁 +6、口粮 +3、营地士气 +5', '负伤守卫：无'],
            chips: [{ label: '废铁 +6', tone: 'good' }, { label: '口粮 +3', tone: 'good' }, { label: '营地士气 +5', tone: 'good' }],
        },
    },
    {
        id: '04-outcome-stranger-visitor',
        kind: 'camp-modal',
        title: '陌生来访 · outcome-stranger-visitor',
        expectedFile: 'outcome-stranger-visitor.webp',
        expectedPos: '50% 60%',
        viewport: [720, 620],
        payload: {
            kind: 'visitor',
            archetype: 'stranger_visitor',
            title: '东门陌生来访者叩门求助',
            badgeLabel: '结识新客',
            badgeTone: 'good',
            subtitle: '抉择 · 腾出角落并提供水粮',
            outcomeText: '风沙夜独行的旅人捧着热粥避过沙暴，对据点的规矩与热忱赞不绝口，愿意暂留外围帮手。',
            detailLines: ['结识 1 名可招募在野访客（初始好感 16）', '获得周边废墟路况口述情报'],
            chips: [{ label: '口粮 -2', tone: 'accent' }, { label: '净水 -2', tone: 'accent' }, { label: '营地士气 +4', tone: 'good' }],
        },
    },
    {
        id: '05-outcome-acid-rain',
        kind: 'camp-modal',
        title: '酸雨压境 · outcome-acid-rain',
        expectedFile: 'outcome-acid-rain.webp',
        expectedPos: '50% 60%',
        viewport: [720, 620],
        payload: {
            kind: 'threat',
            archetype: 'acid_rain',
            title: '强酸雨锋面过境 · 棚膜抢护',
            badgeLabel: '险守防线',
            badgeTone: 'accent',
            subtitle: '防酸棚布紧急覆顶 · 危机落幕',
            outcomeText: '刺鼻的黄绿色酸雾裹挟暴雨掠过营地上空，菜畦棚布保住了大部分作物，但围墙顶铁皮仍有轻微腐蚀。',
            detailLines: ['本场结算：木材 -2、废铁 -2、营地士气 +2', '受损设施：外围木墙（完好度 84%）'],
            chips: [{ label: '木材 -2', tone: 'bad' }, { label: '废铁 -2', tone: 'bad' }, { label: '营地士气 +2', tone: 'good' }],
        },
    },
    {
        id: '06-hud-outcome-modal',
        kind: 'hud-modal',
        title: 'HUD 结果弹窗 · outcome-cold-snap (营地面板关闭时)',
        expectedFile: 'outcome-cold-snap.webp',
        expectedPos: '50% 75%',
        checkContrast: true,
        viewport: [720, 600],
        payload: {
            kind: 'threat',
            archetype: 'deep_freeze',
            title: '寒潮突袭 · 夜间值守回执',
            badgeLabel: '处置落定',
            badgeTone: 'good',
            subtitle: 'HUD 战报回执 · 事件结案',
            outcomeText: '营地面板关闭期间，值守小队按预案封堵了北侧风口并加炭续火，安全熬过了最冷的凌晨时段。',
            detailLines: ['消耗储备木材 3 单位，火塘保持满温', '无人员冻伤，次日照常出工'],
            chips: [{ label: '木材 -3', tone: 'accent' }, { label: '营地士气 +3', tone: 'good' }],
        },
    },
    {
        id: '07-expedition-dest-cold-bunker',
        kind: 'expedition-page',
        title: '探索目的地卡页 · 确认 bgColdNight 恢复为 bg-cold-night-shelter.webp (56% 54%)',
        expectedFile: 'bg-cold-night-shelter.webp',
        expectedPos: '56% 54%',
        viewport: [1080, 920],
    },
];

const campCss = rewriteAssetUrlsToLocal(CAMP_PANEL_CSS);
const hudCss = rewriteAssetUrlsToLocal(getSurvivalHudCss());

const renderedPages = new Map();
for (const sc of scenes) {
    let bodyHtml = '';
    let meta = {};
    if (sc.kind === 'camp-modal') {
        const res = await renderCampOutcomeHtml(sc.payload);
        bodyHtml = `<div id="igs-survival-camp-panel" class="shot-camp-scope">${res.html}</div>`;
        meta = { artUrl: res.art.url, focalPos: res.art.focalPos };
    } else if (sc.kind === 'hud-modal') {
        const res = await renderHudOutcomeHtml(sc.payload);
        bodyHtml = `<div id="igs-survival-igs-hud" class="shot-hud-scope">${res.html}</div>`;
        meta = { artUrl: res.art.url, focalPos: res.art.focalPos };
    } else if (sc.kind === 'expedition-page') {
        const res = await renderExpeditionPageHtml();
        bodyHtml = `<div id="igs-survival-camp-panel" class="shot-camp-scope shot-exp-scope">${res.html}</div>`;
        meta = res.meta;
    }

    const pageHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${sc.title}</title>
<style>
${campCss}
${hudCss}
html, body {
  margin: 0; padding: 0; min-height: 100vh;
  background: #0a0f16; color: #e4ecf5;
  font-family: "Source Han Sans CN", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
.shot-shell {
  padding: 20px; display: flex; flex-direction: column; align-items: center; gap: 12px;
}
.shot-caption {
  width: 100%; max-width: 1020px;
  font-size: 12px; font-weight: 700; color: #9db4ce; letter-spacing: 0.04em;
  display: flex; justify-content: space-between; align-items: center;
  padding: 6px 10px; border-radius: 6px;
  background: rgba(16, 23, 33, 0.9); border: 1px solid rgba(196, 214, 236, 0.16);
}
.shot-camp-scope {
  position: relative !important; inset: auto !important;
  width: 100% !important; height: auto !important;
  display: flex !important; justify-content: center !important;
  background: transparent !important; z-index: 1 !important;
  padding: 0 !important;
}
.shot-camp-scope .igs-camp-outcome-modal {
  width: 100% !important; max-width: 580px !important; margin: 0 auto !important;
}
.shot-exp-scope {
  display: block !important; max-width: 1020px !important;
}
.shot-hud-scope {
  position: relative !important; inset: auto !important;
  width: 100% !important; height: auto !important;
  display: flex !important; justify-content: center !important;
  pointer-events: auto !important;
}
.shot-hud-scope .igs-sh-outcome-modal {
  width: 100% !important; max-width: 580px !important; margin: 0 auto !important;
}
</style>
</head>
<body>
  <div class="shot-shell">
    <div class="shot-caption">
      <span>${sc.title}</span>
      <span>${sc.expectedFile} · focalPos ${sc.expectedPos}</span>
    </div>
    ${bodyHtml}
  </div>
</body>
</html>`;
    renderedPages.set(sc.id, { pageHtml, meta });
}

const mime = {
    '.html': 'text/html; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.otf': 'font/otf',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
};

const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const rel = decodeURIComponent(u.pathname);
    if (rel.startsWith('/scene/')) {
        const id = rel.slice('/scene/'.length).replace(/\.html$/, '');
        const item = renderedPages.get(id);
        if (!item) { res.writeHead(404); res.end('no scene'); return; }
        res.writeHead(200, { 'content-type': mime['.html'], 'cache-control': 'no-store' });
        res.end(item.pageHtml);
        return;
    }
    const file = path.resolve(appRoot, '.' + rel);
    if (!file.startsWith(appRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404);
        res.end('not found');
        return;
    }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const profileDir = fs.mkdtempSync(path.join(process.env.TEMP || appRoot, 'igs-p6-art-cdp-'));
const edge = spawn(EDGE, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = [];

try {
    let cdpPort = 0;
    let version = null;
    for (let i = 0; i < 40 && !version; i++) {
        if (!cdpPort) {
            try {
                cdpPort = Number(fs.readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]) || 0;
            } catch {}
        }
        if (!cdpPort) { await sleep(250); continue; }
        try { version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json(); }
        catch { await sleep(250); }
    }
    if (!version) throw new Error('Edge CDP failed to start');

    const target = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let seq = 0;
    const pending = new Map();
    const consoleErrors = [];
    const badRequests = [];
    const externalRequests = [];

    ws.onmessage = (event) =>{
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
        if (msg.method === 'Runtime.exceptionThrown') {
            consoleErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
        }
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
            consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
        }
        if (msg.method === 'Network.requestWillBeSent') {
            const reqUrl = String(msg.params.request?.url || '');
            if (reqUrl.startsWith('http://') || reqUrl.startsWith('https://')) {
                if (!reqUrl.startsWith(baseUrl)) externalRequests.push(reqUrl);
            }
        }
        if (msg.method === 'Network.responseReceived' && msg.params.response?.status >= 400) {
            badRequests.push(`${msg.params.response.status} ${msg.params.response.url}`);
        }
    };

    const send = (method, params = {}) => new Promise((resolve) => {
        const id = ++seq;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression, awaitPromise = false) =>
        (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })).result?.result?.value;

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');

    for (const sc of scenes) {
        const [width, height] = sc.viewport;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: `${baseUrl}/scene/${sc.id}.html` });
        await sleep(300);
        // 等待全部 img 解码完成
        const imgReport = await evaluate(`(async () => {
            const imgs = [...document.querySelectorAll('img')];
            await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 4000); })));
            return imgs.map((img) => ({
                src: img.getAttribute('src') || '',
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
                objectPosition: getComputedStyle(img).objectPosition,
                alt: img.getAttribute('alt') || '',
            }));
        })()`, true);

        const contentHeight = await evaluate(`Math.ceil(document.querySelector('.shot-shell').getBoundingClientRect().height + 8)`);
        const shotHeight = Math.max(height, Math.min(1600, Number(contentHeight) || height));
        await send('Emulation.setDeviceMetricsOverride', { width, height: shotHeight, deviceScaleFactor: 1, mobile: false });
        await sleep(120);

        const shot = await send('Page.captureScreenshot', { format: 'png' });
        const pngBase64 = shot.result?.data;
        if (!pngBase64) throw new Error(`Failed to capture screenshot for ${sc.id}`);
        const outPath = path.join(outDir, `${sc.id}.png`);
        fs.writeFileSync(outPath, Buffer.from(pngBase64, 'base64'));

        let contrastInfo = null;
        if (sc.checkContrast) {
            // 在隐藏标题文字后重截一张纯背景图（含原图 + 双层遮罩），精确计算白字 #fff 对标题区域像素的 WCAG 对比度
            const titleRect = await evaluate(`(() => {
                const h3 = document.querySelector('.igs-camp-outcome-hero-title h3, .igs-sh-outcome-title h3');
                const sub = document.querySelector('.igs-camp-outcome-hero-sub, .igs-sh-outcome-sub');
                const titleColor = h3 ? getComputedStyle(h3).color : '';
                const textShadow = h3 ? getComputedStyle(h3).textShadow : '';
                const r = h3 ? h3.getBoundingClientRect() : null;
                const sr = sub ? sub.getBoundingClientRect() : null;
                if (h3) h3.style.visibility = 'hidden';
                if (sub) sub.style.visibility = 'hidden';
                return {
                    h3: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null,
                    sub: sr ? { x: Math.round(sr.left), y: Math.round(sr.top), w: Math.round(sr.width), h: Math.round(sr.height) } : null,
                    titleColor,
                    textShadow,
                };
            })()`);
            await sleep(80);
            const bgShot = await send('Page.captureScreenshot', { format: 'png' });
            const bgB64 = bgShot.result?.data || '';
            contrastInfo = await evaluate(`(async () => {
                const img = new Image();
                img.src = 'data:image/png;base64,${bgB64}';
                await new Promise((r) => { img.onload = r; });
                const cv = document.createElement('canvas');
                cv.width = img.width; cv.height = img.height;
                const ctx = cv.getContext('2d');
                ctx.drawImage(img, 0, 0);
                function sampleBox(box) {
                    if (!box || box.w <= 0 || box.h <= 0) return null;
                    const data = ctx.getImageData(box.x, box.y, box.w, box.h).data;
                    let sumL = 0, maxL = 0, minL = 1, brightCount = 0;
                    const lums = [];
                    for (let i = 0; i < data.length; i += 4) {
                        const chan = [data[i], data[i+1], data[i+2]].map((v) => {
                            const s = v / 255;
                            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
                        });
                        const L = 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
                        sumL += L;
                        if (L > maxL) maxL = L;
                        if (L < minL) minL = L;
                        if (L > 0.18) brightCount++;
                        lums.push(L);
                    }
                    lums.sort((a, b) => a - b);
                    const p95 = lums[Math.floor(lums.length * 0.95)] ?? maxL;
                    const avgL = sumL / lums.length;
                    const contrast = (L) => Number(((1.0 + 0.05) / (L + 0.05)).toFixed(2));
                    return {
                        avgLum: Number(avgL.toFixed(4)),
                        p95Lum: Number(p95.toFixed(4)),
                        maxLum: Number(maxL.toFixed(4)),
                        whiteContrastAvg: contrast(avgL),
                        whiteContrastP95: contrast(p95),
                        whiteContrastWorst: contrast(maxL),
                        brightPixelPct: Number(((brightCount / lums.length) * 100).toFixed(2)),
                    };
                }
                return {
                    titleColor: ${JSON.stringify(titleRect.titleColor)},
                    textShadow: ${JSON.stringify(titleRect.textShadow)},
                    h3Box: ${JSON.stringify(titleRect.h3)},
                    h3Metrics: sampleBox(${JSON.stringify(titleRect.h3)}),
                    subMetrics: sampleBox(${JSON.stringify(titleRect.sub)}),
                };
            })()`, true);
        }

        report.push({
            id: sc.id,
            outPath,
            bytes: fs.statSync(outPath).size,
            imgs: imgReport,
            contrastInfo,
        });
    }

    console.log(JSON.stringify({
        ok: true,
        externalRequests,
        badRequests,
        consoleErrors,
        shots: report,
    }, null, 2));
} finally {
    try { edge.kill(); } catch {}
    server.close();
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
}
