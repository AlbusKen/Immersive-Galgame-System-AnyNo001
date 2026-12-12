import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { runSurvivalBuild } from './build-survival.js';

// 在 app/ 执行 npm run build 生成 dist/fonts，再运行本脚本。两个素材包独立定版。
const { values } = parseArgs({
    options: {
        'assets-name': { type: 'string', default: '@example/igs-survival-assets' },
        'assets-version': { type: 'string', default: '1.0.0' },
        'fonts-name': { type: 'string', default: '@example/igs-survival-fonts' },
        'fonts-version': { type: 'string', default: '1.0.0' },
    },
});
const assets = { name: values['assets-name'], version: values['assets-version'] };
const fonts = { name: values['fonts-name'], version: values['fonts-version'] };
const appRoot = path.resolve(import.meta.dirname, '..');
const dist = path.join(appRoot, 'dist');
const release = path.join(appRoot, 'release');
const assetsDir = path.join(release, 'assets');
const fontsDir = path.join(release, 'fonts');
const extDir = path.join(release, 'ext');

function mirrorBase({ name, version }) {
    return `https://registry.npmmirror.com/${name}/${version}/files/`;
}

function writeJson(file, data) {
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

for (const dir of [assetsDir, fontsDir, extDir]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
}

const fontBase = mirrorBase(fonts);
await runSurvivalBuild({ assetBase: mirrorBase(assets), fontBase });
writeJson(path.join(assetsDir, 'package.json'), assets);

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
writeJson(path.join(fontsDir, 'package.json'), fonts);

const { version, entry, style } = JSON.parse(fs.readFileSync(path.join(dist, 'manifest-survival.json'), 'utf8'));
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

- 素材：${assets.name}@${assets.version}
- 字体：${fonts.name}@${fonts.version}
`);
