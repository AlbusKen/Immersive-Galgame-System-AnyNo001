import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { runSurvivalBuild } from './build-survival.js';

// 在 app/ 执行 npm run build 生成 dist/fonts，再运行本脚本。两个素材包独立定版。
const { values } = parseArgs({
    options: {
        'assets-repo': { type: 'string' },
        'assets-ref': { type: 'string' },
        'fonts-repo': { type: 'string' },
        'fonts-ref': { type: 'string' },
    },
});
const assets = { repo: values['assets-repo'], ref: values['assets-ref'] };
const fonts = { repo: values['fonts-repo'], ref: values['fonts-ref'] };
for (const [key, { repo, ref }] of Object.entries({ assets, fonts })) {
    if (!repo) throw new Error(`--${key}-repo 必填。`);
    if (!/^[0-9a-f]{40}$/.test(ref || '')) throw new Error(`--${key}-ref 需要完整 40 位十六进制提交 SHA。`);
}
const appRoot = path.resolve(import.meta.dirname, '..');
const dist = path.join(appRoot, 'dist');
const release = path.join(appRoot, 'release');
const assetsDir = path.join(release, 'assets');
const fontsDir = path.join(release, 'fonts');
const extDir = path.join(release, 'ext');

function mirrorBase({ repo, ref }) {
    return `https://cdn.jsdmirror.com/gh/${repo}@${ref}/`;
}

function writeJson(file, data) {
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

for (const dir of [assetsDir, fontsDir]) {
    fs.mkdirSync(dir, { recursive: true });
    for (const name of fs.readdirSync(dir)) {
        if (name !== '.git') fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
}
fs.rmSync(extDir, { recursive: true, force: true });
fs.mkdirSync(extDir, { recursive: true });

const fontBase = mirrorBase(fonts);
await runSurvivalBuild({ assetBase: mirrorBase(assets), fontBase });
const { version, entry, style } = JSON.parse(fs.readFileSync(path.join(dist, 'manifest-survival.json'), 'utf8'));
fs.writeFileSync(path.join(assetsDir, 'README.md'), `素材来自 IGS 项目，由生存版构建脚本导出，供 IGS ${version} 加载。\n`);

// 只复制本版 CSS 引用的切片目录和独立字体，保留 dist/fonts 的许可文件。
const css = fs.readFileSync(path.join(dist, 'igs-survival.bundle.css'), 'utf8');
const fontSource = path.join(dist, 'fonts');
const entries = new Set(fs.readdirSync(fontSource).filter((name) => name.endsWith('.txt')));
for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) {
    if (url.startsWith(fontBase)) entries.add(url.slice(fontBase.length).split('/')[0]);
}
for (const name of entries) {
    fs.cpSync(path.join(fontSource, name), path.join(fontsDir, name), { recursive: true });
}
fs.writeFileSync(path.join(fontsDir, 'README.md'), `字体和切片来自 IGS 的 app/dist/fonts，供 IGS ${version} 加载。许可文件见本目录下的 .txt 文件。\n`);

// 不声明 js / css：由末日卡加载，避免酒馆启动时自动引导。
writeJson(path.join(extDir, 'manifest.json'), {
    display_name: 'IGS 生存版',
    version,
    author: 'AlbusKen',
});
for (const file of [entry, style]) {
    fs.copyFileSync(path.join(dist, file), path.join(extDir, file));
}
fs.writeFileSync(path.join(extDir, 'README.md'), `# IGS 生存版 ${version}

将本目录安装为酒馆第三方扩展 igs-survival-ext。由末日卡加载脚本和样式，不自动启动。

- 素材：${assets.repo}@${assets.ref}
- 字体：${fonts.repo}@${fonts.ref}
`);
