#!/usr/bin/env node
// 一鍵建置免伺服器 APK：
//   1. 建置 Web（standalone 模式）  2. 產生 Capacitor Android 專案（首次）
//   3. 套用圖示/啟動畫面           4. Gradle 組裝 APK 並複製到 dist-apk/
// 需求：Node 24+、pnpm、JDK 21、Android SDK（ANDROID_HOME，含 platform 35 與 build-tools）
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobileDir = resolve(here, '..');
const repoRoot = resolve(mobileDir, '..', '..');
const androidDir = join(mobileDir, 'android');
const args = new Set(process.argv.slice(2));
const release = args.has('--release');
const syncOnly = args.has('--sync-only');
const isWin = process.platform === 'win32';

function run(cmd, cmdArgs, cwd) {
  console.log(`\n$ ${cmd} ${cmdArgs.join(' ')}   (${cwd})`);
  const result = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit', shell: isWin });
  if (result.status !== 0) {
    console.error(`\n✗ 指令失敗：${cmd} ${cmdArgs.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, visit);
    else visit(full);
  }
}

// 1. Web
run('pnpm', ['--filter', '@weather/web', 'build:standalone'], repoRoot);

// 2. Android 專案（只在第一次產生；之後僅同步 Web 資源）
if (!existsSync(androidDir)) {
  run('pnpm', ['exec', 'cap', 'add', 'android'], mobileDir);
}

// 3. 圖示與啟動畫面
const resSrc = join(mobileDir, 'assets', 'res');
const resDst = join(androidDir, 'app', 'src', 'main', 'res');
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  const from = join(resSrc, `mipmap-${density}`);
  if (existsSync(from)) cpSync(from, join(resDst, `mipmap-${density}`), { recursive: true });
}
if (existsSync(resDst)) {
  walk(resDst, (file) => {
    if (file.endsWith('splash.png')) copyFileSync(join(resSrc, 'splash.png'), file);
  });
}

run('pnpm', ['exec', 'cap', 'sync', 'android'], mobileDir);
if (syncOnly) process.exit(0);

// 4. Gradle
const gradlew = isWin ? 'gradlew.bat' : './gradlew';
run(gradlew, [release ? 'assembleRelease' : 'assembleDebug'], androidDir);

const outDir = join(mobileDir, 'dist-apk');
mkdirSync(outDir, { recursive: true });
const variant = release ? 'release' : 'debug';
const builtDir = join(androidDir, 'app', 'build', 'outputs', 'apk', variant);
const apk = readdirSync(builtDir).find((f) => f.endsWith('.apk'));
if (!apk) {
  console.error(`✗ 找不到 ${builtDir} 內的 APK`);
  process.exit(1);
}
const target = join(outDir, `reink-weather-${variant}.apk`);
copyFileSync(join(builtDir, apk), target);
console.log(`\n✓ 完成：${target}`);
if (release && apk.includes('unsigned')) {
  console.log(
    '  ⚠ release APK 尚未簽章，需用 zipalign + apksigner 簽章後才能安裝（見 docs/standalone-apk.md）。\n' +
      '  只想自用請直接使用預設的 debug 版：pnpm apk',
  );
}
