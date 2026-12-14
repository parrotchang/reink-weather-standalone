import {
  AccuWeatherProvider,
  CwaProvider,
  OpenMeteoProvider,
  ACCUWEATHER_PROVIDER_ID,
  CWA_PROVIDER_ID,
  OPEN_METEO_PROVIDER_ID,
  createDefaultProviderConfig,
  type WeatherProvider,
} from '@weather/core';
import type { Hono } from 'hono';
import { createSynthesisEngineFromConfig, loadWeatherAppConfig } from '../../../api/src/config.js';
import type { WeatherDatabase } from '../../../api/src/db/database.js';
import { runMigrations } from '../../../api/src/db/migrations.js';
import { DefaultLocationRepository } from '../../../api/src/db/repositories/default-location-repository.js';
import { ForecastCacheRepository } from '../../../api/src/db/repositories/forecast-cache-repository.js';
import { KindleSettingsRepository } from '../../../api/src/db/repositories/kindle-settings-repository.js';
import { ProviderConfigRepository } from '../../../api/src/db/repositories/provider-config-repository.js';
import { ScheduleEventRepository } from '../../../api/src/db/repositories/schedule-event-repository.js';
import { DatabaseMaintenanceService } from '../../../api/src/services/database-maintenance.js';
import { ForecastService } from '../../../api/src/services/forecast-service.js';
import { openBrowserSqlite, type BrowserSqlite } from './sqljs-adapter.js';
import {
  createAccuWeatherKeyStore,
  loadProviderSettings,
  saveProviderSettings,
  type ProviderSettings,
} from './settings.js';
import { createStandaloneApp } from './standalone-app.js';

const REQUEST_DEADLINE_MS = 20_000;

export interface StandaloneRuntime {
  /** 處理一個 `/api/*` 請求（等同伺服器的 `app.fetch`） */
  handle(request: Request): Promise<Response>;
  /** 立即把資料庫寫入裝置儲存空間 */
  flush(): void;
}

function openWeatherDatabase(sqlite: BrowserSqlite, now: () => Date): WeatherDatabase {
  const raw = sqlite.asDatabaseSync();
  const appliedMigrations = runMigrations(raw, now);
  return {
    path: 'browser-localstorage',
    db: raw,
    appliedMigrations,
    defaultLocations: new DefaultLocationRepository(raw, now),
    scheduleEvents: new ScheduleEventRepository(raw, now),
    forecastCache: new ForecastCacheRepository(raw, now),
    providerConfigs: new ProviderConfigRepository(raw, now),
    kindleSettings: new KindleSettingsRepository(raw, now),
    close() {
      sqlite.close();
    },
  };
}

function buildProviders(settings: ProviderSettings, fetchFn: typeof fetch): WeatherProvider[] {
  const appConfig = loadWeatherAppConfig({
    CWA_TOWNSHIP_MODE: settings.cwaTownshipMode,
    OPEN_METEO_MODEL: settings.openMeteoModel,
  });
  return [
    new CwaProvider({
      apiKey: settings.cwaApiKey,
      townshipForecastMode: appConfig.cwaTownshipMode,
      fetchFn,
    }),
    new OpenMeteoProvider({
      model: appConfig.openMeteo.model,
      drizzleMaxMm: appConfig.openMeteo.drizzleMaxMm,
      fetchFn,
    }),
    new AccuWeatherProvider({
      apiKey: settings.accuweatherApiKey,
      includeDaily: settings.accuweatherIncludeDaily,
      locationKeyStore: createAccuWeatherKeyStore(),
      fetchFn,
    }),
  ];
}

/**
 * 啟動免伺服器執行環境：開啟（或建立）裝置內 SQLite、組裝 Provider 與綜合引擎、建立 Hono 路由。
 * @param nativeFetch 對外網路請求使用的 fetch（Android 上由 CapacitorHttp 提供，不受 CORS 限制）
 */
export async function createStandaloneRuntime(
  nativeFetch: typeof fetch,
  webFetch: typeof fetch = nativeFetch,
): Promise<StandaloneRuntime> {
  const now = (): Date => new Date();
  const sqlite = await openBrowserSqlite(webFetch);
  const db = openWeatherDatabase(sqlite, now);

  // 刻意包一層：Provider 以 `this.fetchFn(...)` 呼叫，直接傳入 window.fetch 會觸發 "Illegal invocation"。
  // 同時加上總逾時：原生 HTTP 外掛不一定會處理 AbortSignal，避免單一來源卡住整個預報。
  const fetchFn: typeof fetch = (input, init) =>
    new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Request timed out after ${REQUEST_DEADLINE_MS}ms`)),
        REQUEST_DEADLINE_MS,
      );
      nativeFetch(input, init).then(
        (response) => {
          clearTimeout(timer);
          resolve(response);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });

  let app: Hono;

  const rebuild = (): void => {
    const settings = loadProviderSettings();
    const providers = buildProviders(settings, fetchFn);
    const appConfig = loadWeatherAppConfig({
      SYNTHESIS_PRIMARY_PROVIDER: settings.primaryProvider,
    });

    db.providerConfigs.ensureDefaults(
      providers.map((provider) =>
        createDefaultProviderConfig(provider, {
          // 需要金鑰的來源：沒填金鑰就預設停用，避免首次啟動出現失敗訊息
          enabled:
            provider.id === CWA_PROVIDER_ID
              ? settings.cwaApiKey !== ''
              : provider.id === ACCUWEATHER_PROVIDER_ID
                ? settings.accuweatherApiKey !== ''
                : true,
        }),
      ),
    );

    const forecastService = new ForecastService({
      db,
      providers,
      synthesisEngine: createSynthesisEngineFromConfig(appConfig),
      smartDayFocus: appConfig.synthesis.smartDayFocus,
    });

    app = createStandaloneApp({
      db,
      forecastService,
      now,
      onProviderSettingsChanged(previous, next) {
        saveProviderSettings(next);

        // 金鑰從無到有 → 自動啟用；被清空 → 自動停用
        const toggle = (providerId: string, before: string, after: string): void => {
          if (before === '' && after !== '') {
            db.providerConfigs.update(providerId, { enabled: true });
          } else if (before !== '' && after === '') {
            db.providerConfigs.update(providerId, { enabled: false });
          }
        };
        toggle(CWA_PROVIDER_ID, previous.cwaApiKey, next.cwaApiKey);
        toggle(ACCUWEATHER_PROVIDER_ID, previous.accuweatherApiKey, next.accuweatherApiKey);

        // 設定變更後強制重新抓取：快取鍵不含金鑰 / 模式，避免沿用舊資料
        db.db.prepare('DELETE FROM forecast_cache').run();
        rebuild();
      },
    });
  };

  rebuild();

  const maintenance = new DatabaseMaintenanceService({
    db,
    scheduleEventRetentionDays: loadWeatherAppConfig({}).maintenance.scheduleEventRetentionDays,
  });
  maintenance.start();

  return {
    handle: (request) => Promise.resolve(app.fetch(request)),
    flush: () => sqlite.persistNow(),
  };
}

export { OPEN_METEO_PROVIDER_ID };
