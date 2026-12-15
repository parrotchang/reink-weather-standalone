# 免伺服器單機 APK（電子紙閱讀器版）

## 架構

原本：瀏覽器 → Hono API（Node）→ node:sqlite / resvg → 氣象 API
現在：**整個後端搬進 App 內的 WebView**，沒有任何自架伺服器。

| 原本（伺服器） | 單機版 |
|---|---|
| `fetch('/api/*')` → Node 上的 Hono | `apps/web/src/standalone/install.ts` 攔截 `/api/*`，交給 App 內的 Hono（`app.fetch`） |
| `node:sqlite` 檔案 | `sql.js`（SQLite→WASM），內容序列化到 localStorage（`sqljs-adapter.ts`，Repository / Migration 原封不動沿用） |
| 環境變數放 API 金鑰 | App 內「設定」頁，只存在本機 |
| resvg 轉 PNG → 推送到裝置 | 直接顯示 SVG 看板（`/api/render/eink.svg`），「電子紙看板」頁可全螢幕、自動更新 |
| 瀏覽器 CORS | Capacitor `CapacitorHttp` 以原生 HTTP 呼叫氣象 API，不受 CORS 限制 |

伺服器模式（`pnpm dev` / `pnpm start`）完全保留；單機版由 `vite --mode standalone` 啟用（`VITE_STANDALONE=true`）。

## 新增 MET Norway

- `packages/core/src/providers/met-norway/`（Locationforecast 2.0 compact，免金鑰、預設啟用）
- 前 ~60 小時的逐小時資料聚合為台灣時間 3 小時區段，之後為 6 小時區段（最多 7 天）。
- MET 要求識別 User-Agent；瀏覽器無法設定，但 APK 的原生 HTTP 可以。可在「設定」填選填聯絡方式。
- 已知限制：compact 資料沒有體感溫度，逐小時降雨機率取自涵蓋該時段的 6 小時預報。

## 新增 AccuWeather

- `packages/core/src/providers/accuweather/`
- 流程：經緯度 → Location Key（快取，省額度）→ 12 小時逐時預報（聚合成 3 小時）＋ 5 日預報（拆成白天 07–19／夜間 19–07 兩段 12 小時，只接在逐時之後）。
- 若其中一個端點失敗（例如方案不含逐時），會用另一個降級。
- 預設每 180 分鐘更新一次：免費方案每日 50 次，每次更新用 2 次（可在設定關閉 5 日預報降為 1 次）。
- 已知限制：AccuWeather 5 日預報只給「整日」高低溫，白天／夜間兩段使用同一組溫度範圍。
- 未填金鑰時自動停用；填入後自動啟用。

## 建置 APK

需求：Node 24+、pnpm 10、JDK 21、Android SDK（`ANDROID_HOME`，platform 35 + build-tools 35）。

```bash
pnpm install --no-frozen-lockfile   # 新增了 sql.js / hono / Capacitor，pnpm-lock.yaml 需重新產生
pnpm apk                            # → apps/mobile/dist-apk/reink-weather-debug.apk
```

沒有 Android 環境：把專案推到 GitHub，執行 Actions →「Build standalone APK」，在 Artifacts 下載 APK。

debug 版已用 debug 金鑰簽章，可直接側載安裝，自用足夠。要發佈簽章版：`pnpm --filter @weather/mobile apk:release` 後用 `zipalign` + `apksigner` 簽章。

## 安裝到電子紙閱讀器

1. 閱讀器開啟「允許安裝未知來源 App」，把 APK 複製過去（USB / 雲端）後點開安裝。
2. 開啟 App → **預設地區** 新增縣市/鄉鎮 → **設定** 填 AccuWeather（與/或 CWA）金鑰 → 按「儲存並測試連線」。
3. **電子紙看板** →「全螢幕看板」。點畫面重新整理、點右上角或按返回離開。
4. Boox 等機種請在系統的 App 優化／刷新模式把本 App 設為「A2／快速」或「正常」依喜好；休眠時間在系統設定調整。

需求：Android 6+，且 Android System WebView／Chromium 版本約 87 以上（多數 Android 10+ 的電子紙機種符合）。

## 尚未驗證（請務必先試）

此程式碼是在無網路、無 Android SDK 的環境完成，**未實際編譯 APK、也未在真機執行**。已驗證的只有：AccuWeather provider（以模擬回應測試 8 項通過）與所有新檔案的語法。第一次建置若失敗，最可能的位置：
- 型別檢查（`pnpm typecheck`）— 新增了跨套件引用 `apps/api/src`；
- `sql.js` 在 Vite 的載入、Capacitor 的 `CapacitorHttp` 行為；
- 各電子紙機種的 WebView 版本。
