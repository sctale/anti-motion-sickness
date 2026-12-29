/**
 * 图标产物校验（mipmap 下由 replace_icons.ps1 生成的 webp）。
 *
 * 守的是 v0.5.0 的一个真 bug：monochrome 层曾被 `format=gray` 转成无 alpha 的三通道纯黑，
 * Android 13+ 的主题图标是按 alpha 通道做蒙版的 —— 整张不透明就会被系统涂成一整块纯色。
 * 这类错误「看起来转换成功、日志全绿」，只有量一下产物才抓得到。
 *
 * 用法：node tools/verify/icon-assets.mjs   （退出码非 0 表示产物不合格）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const ASSETS = path.join(ROOT, 'assets');
const DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];

const problems = [];
const checked = [];

async function alphaInfo(file) {
  const meta = await sharp(file).metadata();
  const stats = await sharp(file).stats();
  const alpha = stats.channels[meta.hasAlpha ? stats.channels.length - 1 : null];
  return { hasAlpha: !!meta.hasAlpha, channels: meta.channels, alphaMin: alpha ? alpha.min : null, alphaMax: alpha ? alpha.max : null };
}

/** ph 是给人看的标记，真正判错靠返回的 problems */
async function expectAlpha(file, label, { needHoles = true } = {}) {
  if (!fs.existsSync(file)) {
    problems.push(`${label} 不存在：${path.relative(ROOT, file)}`);
    return;
  }
  try {
    const info = await alphaInfo(file);
    checked.push(`${label} hasAlpha=${info.hasAlpha} min=${info.alphaMin} max=${info.alphaMax}`);
    if (!info.hasAlpha) {
      problems.push(`${label} 没有 alpha 通道（channels=${info.channels}）—— 是不是又被转成了无 alpha 的灰度格式？`);
    } else if (needHoles && !(info.alphaMin === 0 && info.alphaMax === 255)) {
      problems.push(`${label} 的 alpha 范围是 ${info.alphaMin}..${info.alphaMax}，应为 0..255（透明底 + 不透明点）`);
    }
  } catch (e) {
    problems.push(`${label} 读取失败：${e.message}`);
  }
}

// 1) 源 PNG 必须带 alpha（否则后面怎么转都救不回来）
await expectAlpha(path.join(ASSETS, 'android-icon-monochrome.png'), 'assets/android-icon-monochrome.png');

// 2) 每个 dpi 的 monochrome / foreground 层都必须带 alpha
for (const dpi of DENSITIES) {
  await expectAlpha(
    path.join(RES, `mipmap-${dpi}`, 'ic_launcher_monochrome.webp'),
    `mipmap-${dpi}/ic_launcher_monochrome.webp`
  );
  await expectAlpha(
    path.join(RES, `mipmap-${dpi}`, 'ic_launcher_foreground.webp'),
    `mipmap-${dpi}/ic_launcher_foreground.webp`
  );
}

if (problems.length) {
  console.error('✗ 图标产物校验失败：');
  for (const p of problems) console.error('  · ' + p);
  console.error('  提示：monochrome 层必须保留 alpha（不要用 format=gray）；重新跑 replace_icons.ps1。');
  process.exit(1);
}

console.log(`✓ 图标产物通过：${checked.length} 个文件带 alpha（monochrome 层 alpha 0..255，主题图标不会变成纯色块）`);
