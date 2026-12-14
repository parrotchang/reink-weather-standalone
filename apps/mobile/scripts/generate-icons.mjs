// 產生黑白高對比 App 圖示與白色啟動畫面（一次性工具；產物已提交到 assets/res）
// 用法：node scripts/generate-icons.mjs（需要 sharp）
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'res');

const rays = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  const x1 = 170 + Math.cos(a) * 78;
  const y1 = 170 + Math.sin(a) * 78;
  const x2 = 170 + Math.cos(a) * 112;
  const y2 = 170 + Math.sin(a) * 112;
  return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
}).join('');

// 前景：置於 432x432 畫布中央 ~66% 安全區內（Android 自適應圖示）
const glyph = `
  <g stroke="#000" stroke-width="16" stroke-linecap="round" fill="none">${rays}</g>
  <circle cx="170" cy="170" r="52" fill="#000"/>
  <path d="M190 292 a44 44 0 0 1 12-86 a62 62 0 0 1 118 14 a40 40 0 0 1 -6 72 z" fill="#fff" stroke="#000" stroke-width="16" stroke-linejoin="round"/>`;

const foregroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 432 432"><g transform="translate(46 46) scale(0.78)">${glyph}</g></svg>`;
const legacySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 432 432"><rect x="12" y="12" width="408" height="408" rx="72" fill="#fff" stroke="#000" stroke-width="12"/><g transform="translate(46 46) scale(0.78)">${glyph}</g></svg>`;
const roundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 432 432"><circle cx="216" cy="216" r="204" fill="#fff" stroke="#000" stroke-width="12"/><g transform="translate(46 46) scale(0.78)">${glyph}</g></svg>`;

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

for (const [name, scale] of Object.entries(densities)) {
  const dir = join(root, `mipmap-${name}`);
  mkdirSync(dir, { recursive: true });
  const legacy = Math.round(48 * scale);
  const adaptive = Math.round(108 * scale);
  await sharp(Buffer.from(legacySvg)).resize(legacy, legacy).png().toFile(join(dir, 'ic_launcher.png'));
  await sharp(Buffer.from(roundSvg)).resize(legacy, legacy).png().toFile(join(dir, 'ic_launcher_round.png'));
  await sharp(Buffer.from(foregroundSvg)).resize(adaptive, adaptive).png().toFile(join(dir, 'ic_launcher_foreground.png'));
}

// 全白啟動畫面（取代 Capacitor 預設 Logo；電子紙上不需要閃一下大圖）
await sharp({ create: { width: 480, height: 320, channels: 3, background: '#ffffff' } })
  .png()
  .toFile(join(root, 'splash.png'));
writeFileSync(join(root, 'README.txt'), '由 scripts/generate-icons.mjs 產生；build-apk.mjs 會在 cap add android 之後複製到 android/app/src/main/res。\n');
console.log('icons generated in', root);
