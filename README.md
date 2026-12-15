# reink-weather（單機版）

免伺服器的電子紙天氣看板 Android App。整合 **中央氣象署 CWA**、**Open-Meteo**、**AccuWeather**、**MET Norway（挪威氣象局）** 四個資料來源，依你的預設地區與日曆行程產生高對比黑白看板，可安裝在開放式電子閱讀器（Boox、文石、掌閱等 Android 機種）。

<p align="center">
  <img src="./docs/assets/eink-preview.png" alt="電子紙天氣看板預覽（示範資料）" width="760" />
</p>

## 特色

- **完全單機**：後端（Hono API + SQLite）直接在 App 的 WebView 內執行，不需要任何伺服器。
- **多來源融合**：以主來源搭配其他來源交叉比對，產生信心等級；沒有任何金鑰時，Open-Meteo 即可單獨使用。
- **生活節奏**：`smart_day` 白天看今日、晚間自動切到明日；行程有地點時自動切換該地區預報。
- **電子紙友善**：純黑白高對比、無動畫；全螢幕看板只在內容改變時才重繪。

## 建置與安裝

見 [docs/standalone-apk.md](docs/standalone-apk.md)。最快的方式：推到 GitHub，執行 Actions →「Build standalone APK」，下載 `reink-weather-debug.apk` 側載安裝。

本機建置：

```bash
pnpm install --no-frozen-lockfile
pnpm apk            # 需 Node 24+、pnpm 10、JDK 21、Android SDK
```

## 使用

1. 左上 ☰ 選單 →「預設地區」新增縣市或鄉鎮。
2. 「設定」填入 AccuWeather、CWA 金鑰（金鑰只存在本機）→「儲存並測試連線」。
3. 「電子紙看板」→「全螢幕看板」。

## 開發

```bash
pnpm dev:standalone   # 在桌面瀏覽器預覽單機版（外部氣象 API 可能受 CORS 限制）
pnpm typecheck
pnpm test
```

專案結構：`packages/shared`（共用 Schema）、`packages/core`（Provider 與融合引擎）、`apps/api`（Repository、預報服務、SVG 渲染；亦可獨立作為 Node 伺服器）、`apps/web`（介面與 App 內 runtime）、`apps/mobile`（Capacitor Android 外殼）。

授權：見 [LICENSE](LICENSE)。
