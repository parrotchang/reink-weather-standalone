import { readJson, writeJson } from './storage.js';

const PROVIDER_SETTINGS_KEY = 'reink-weather.provider-settings.v1';
const EINK_SETTINGS_KEY = 'reink-weather.eink-settings.v1';
const ACCUWEATHER_KEYS_KEY = 'reink-weather.accuweather-location-keys.v1';

export type CwaTownshipMode = '3d' | '7d' | '3d+7d';
export type EinkOrientation = 'landscape-right' | 'portrait';

/** 氣象來源與融合設定（API 金鑰僅存於本機裝置，不會上傳到任何伺服器） */
export interface ProviderSettings {
  cwaApiKey: string;
  accuweatherApiKey: string;
  /** MET Norway 不需金鑰；此為選填聯絡方式（Email 或網址），附在 User-Agent 供 MET 識別 */
  metNorwayContact: string;
  cwaTownshipMode: CwaTownshipMode;
  openMeteoModel: string;
  /** AccuWeather 是否同時抓取 5 日預報（每次更新消耗 2 次而非 1 次 API 額度） */
  accuweatherIncludeDaily: boolean;
  /** 融合主錨點：cwa / open-meteo / accuweather / met-norway / none */
  primaryProvider: string;
}

export const DEFAULT_PROVIDER_SETTINGS: ProviderSettings = {
  cwaApiKey: '',
  accuweatherApiKey: '',
  metNorwayContact: '',
  cwaTownshipMode: '3d',
  openMeteoModel: 'best_match',
  accuweatherIncludeDaily: true,
  primaryProvider: 'cwa',
};

/** 電子紙看板顯示設定 */
export interface EinkSettings {
  orientation: EinkOrientation;
  /** 預報涵蓋小時數（1–168） */
  hours: number;
  /** 看板模式自動更新間隔（分鐘，0 = 不自動更新） */
  autoRefreshMinutes: number;
  /** 看板模式嘗試保持螢幕喚醒（依裝置 WebView 支援度） */
  keepAwake: boolean;
}

export const DEFAULT_EINK_SETTINGS: EinkSettings = {
  orientation: 'landscape-right',
  hours: 36,
  autoRefreshMinutes: 30,
  keepAwake: false,
};

export function loadProviderSettings(): ProviderSettings {
  return sanitizeProviderSettings(readJson(PROVIDER_SETTINGS_KEY, DEFAULT_PROVIDER_SETTINGS));
}

export function sanitizeProviderSettings(input: Partial<ProviderSettings>): ProviderSettings {
  const merged = { ...DEFAULT_PROVIDER_SETTINGS, ...input };
  const mode: CwaTownshipMode =
    merged.cwaTownshipMode === '7d' || merged.cwaTownshipMode === '3d+7d' ? merged.cwaTownshipMode : '3d';
  const primary = String(merged.primaryProvider ?? '').trim().toLowerCase();
  return {
    cwaApiKey: String(merged.cwaApiKey ?? '').trim(),
    accuweatherApiKey: String(merged.accuweatherApiKey ?? '').trim(),
    metNorwayContact: String(merged.metNorwayContact ?? '').trim().slice(0, 120),
    cwaTownshipMode: mode,
    openMeteoModel: String(merged.openMeteoModel ?? '').trim() || 'best_match',
    accuweatherIncludeDaily: merged.accuweatherIncludeDaily !== false,
    primaryProvider: primary === '' ? 'cwa' : primary,
  };
}

export function saveProviderSettings(settings: ProviderSettings): void {
  writeJson(PROVIDER_SETTINGS_KEY, settings);
}

export function loadEinkSettings(): EinkSettings {
  return sanitizeEinkSettings(readJson(EINK_SETTINGS_KEY, DEFAULT_EINK_SETTINGS));
}

export function sanitizeEinkSettings(input: Partial<EinkSettings>): EinkSettings {
  const merged = { ...DEFAULT_EINK_SETTINGS, ...input };
  const hours = Number(merged.hours);
  const refresh = Number(merged.autoRefreshMinutes);
  return {
    orientation: merged.orientation === 'portrait' ? 'portrait' : 'landscape-right',
    hours: Number.isFinite(hours) ? Math.min(168, Math.max(1, Math.round(hours))) : 36,
    autoRefreshMinutes: Number.isFinite(refresh) ? Math.min(1440, Math.max(0, Math.round(refresh))) : 30,
    keepAwake: merged.keepAwake === true,
  };
}

export function saveEinkSettings(settings: EinkSettings): void {
  writeJson(EINK_SETTINGS_KEY, settings);
}

/** AccuWeather Location Key 持久化快取（省下每次啟動的一次 API 呼叫） */
export function createAccuWeatherKeyStore(): {
  get(cacheKey: string): string | undefined;
  set(cacheKey: string, locationKey: string): void;
} {
  return {
    get(cacheKey) {
      const map = readJson<Record<string, string>>(ACCUWEATHER_KEYS_KEY, {});
      return typeof map[cacheKey] === 'string' ? map[cacheKey] : undefined;
    },
    set(cacheKey, locationKey) {
      const map = readJson<Record<string, string>>(ACCUWEATHER_KEYS_KEY, {});
      map[cacheKey] = locationKey;
      writeJson(ACCUWEATHER_KEYS_KEY, map);
    },
  };
}
