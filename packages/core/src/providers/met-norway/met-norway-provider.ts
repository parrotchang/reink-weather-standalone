import {
  NormalizedForecastSlotSchema,
  type LocationRef,
  type NormalizedForecastSlot,
  type WeatherCondition,
} from '@weather/shared';
import type { WeatherProvider } from '../../provider.js';
import { formatTaipeiIsoTimestamp } from '../cwa/cwa-provider.js';
import { MetNorwayForecastResponseSchema, type MetNorwayTimeseriesItem } from './schema.js';
import { mapMetNorwaySymbol } from './weather-code.js';

export const MET_NORWAY_PROVIDER_ID = 'met-norway';
export const MET_NORWAY_PROVIDER_NAME = 'MET Norway';
export const MET_NORWAY_DEFAULT_BASE_URL = 'https://api.met.no/weatherapi/locationforecast/2.0';
/** MET 建議同一座標不要過度頻繁請求；預設 60 分鐘 */
export const MET_NORWAY_DEFAULT_FETCH_INTERVAL_MINUTES = 60;
export const MET_NORWAY_DEFAULT_TIMEOUT_MS = 15_000;
export const MET_NORWAY_DEFAULT_USER_AGENT =
  'reink-weather/0.1 github.com/parrotchang/reink-weather-standalone';

export type MetNorwayProviderErrorCode =
  | 'UNSUPPORTED_LOCATION'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'HTTP_ERROR'
  | 'INVALID_JSON'
  | 'INVALID_RESPONSE';

export class MetNorwayProviderError extends Error {
  readonly code: MetNorwayProviderErrorCode;
  readonly statusCode?: number;

  constructor(
    code: MetNorwayProviderErrorCode,
    message: string,
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'MetNorwayProviderError';
    this.code = code;
    this.statusCode = options?.statusCode;
  }
}

export interface MetNorwayProviderOptions {
  baseUrl?: string;
  /** 可選：聯絡方式（Email 或網址），會附在 User-Agent，符合 MET 使用條款 */
  contact?: string;
  userAgent?: string;
  defaultFetchIntervalMinutes?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  now?: () => Date;
}

const HOUR_MS = 60 * 60 * 1000;
const THREE_HOURS_MS = 3 * HOUR_MS;
const SIX_HOURS_MS = 6 * HOUR_MS;
const TAIPEI_OFFSET_MS = 8 * HOUR_MS;
const MAX_HORIZON_MS = 7 * 24 * HOUR_MS;

const SEVERITY: Readonly<Record<WeatherCondition, number>> = Object.freeze({
  thunderstorm: 6,
  heavy_rain: 5,
  rain: 4,
  fog: 3,
  cloudy: 2,
  partly_cloudy: 1,
  clear: 0,
  unknown: -1,
});

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}
function avg(values: readonly number[]): number | undefined {
  return values.length === 0 ? undefined : values.reduce((s, v) => s + v, 0) / values.length;
}

function estimateProbability(amountMm: number | undefined, condition: WeatherCondition): number {
  if (amountMm !== undefined) {
    if (amountMm >= 5) return 80;
    if (amountMm >= 1) return 65;
    if (amountMm >= 0.3) return 45;
    return 0;
  }
  if (condition === 'thunderstorm' || condition === 'heavy_rain') return 75;
  if (condition === 'rain') return 50;
  return 0;
}

function toIso(epochMs: number): string {
  return formatTaipeiIsoTimestamp(new Date(epochMs));
}

interface Bucket {
  startMs: number;
  temps: number[];
  amounts: number[];
  symbols: (string | undefined)[];
  humidity: number[];
  wind: number[];
  probs: number[];
}

function pickWorstSymbol(symbols: readonly (string | undefined)[]) {
  let best = mapMetNorwaySymbol(undefined);
  for (const symbol of symbols) {
    const mapped = mapMetNorwaySymbol(symbol);
    if (SEVERITY[mapped.condition] > SEVERITY[best.condition]) best = mapped;
  }
  return best;
}

function extrasOf(humidity: number | undefined, wind: number | undefined) {
  const extras: NonNullable<NormalizedForecastSlot['extras']> = {};
  if (humidity !== undefined) extras.humidity = clamp(Math.round(humidity), 0, 100);
  if (wind !== undefined) extras.windSpeedMs = round1(Math.max(0, wind));
  return Object.keys(extras).length > 0 ? { extras } : {};
}

/**
 * 解析 MET Norway locationforecast/2.0 compact 回應。
 * - 逐小時資料（next_1_hours，約前 60 小時）聚合為台灣時間 3 小時區段；
 * - 其後僅有 6 小時資料（next_6_hours），直接輸出為 6 小時區段（最多 7 天）。
 */
export function parseMetNorwayForecast(
  rawJson: unknown,
  location: LocationRef,
  fetchedAt: string,
  nowMs: number = Date.now(),
): NormalizedForecastSlot[] {
  const parsed = MetNorwayForecastResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new MetNorwayProviderError('INVALID_RESPONSE', 'Invalid MET Norway response shape', {
      cause: parsed.error,
    });
  }

  const items: { ms: number; item: MetNorwayTimeseriesItem }[] = [];
  for (const item of parsed.data.properties.timeseries) {
    const ms = Date.parse(item.time);
    if (!Number.isFinite(ms)) {
      throw new MetNorwayProviderError('INVALID_RESPONSE', `Invalid MET Norway time: "${item.time}"`);
    }
    items.push({ ms, item });
  }
  items.sort((a, b) => a.ms - b.ms);

  const buckets = new Map<number, Bucket>();
  for (const { ms, item } of items) {
    const hour = item.data.next_1_hours;
    const temp = item.data.instant.details.air_temperature;
    if (!hour || temp === undefined || ms + HOUR_MS <= nowMs) continue;
    const startMs = Math.floor((ms + TAIPEI_OFFSET_MS) / THREE_HOURS_MS) * THREE_HOURS_MS - TAIPEI_OFFSET_MS;
    let bucket = buckets.get(startMs);
    if (!bucket) {
      bucket = { startMs, temps: [], amounts: [], symbols: [], humidity: [], wind: [], probs: [] };
      buckets.set(startMs, bucket);
    }
    bucket.temps.push(temp);
    const amount = hour.details?.precipitation_amount;
    if (amount !== undefined) bucket.amounts.push(amount);
    bucket.symbols.push(hour.summary?.symbol_code);
    const h = item.data.instant.details.relative_humidity;
    if (h !== undefined) bucket.humidity.push(h);
    const w = item.data.instant.details.wind_speed;
    if (w !== undefined) bucket.wind.push(w);
    const p = item.data.next_6_hours?.details?.probability_of_precipitation;
    if (p !== undefined) bucket.probs.push(p);
  }

  const slots: NormalizedForecastSlot[] = [];
  let cursorMs = 0;
  for (const bucket of [...buckets.values()].sort((a, b) => a.startMs - b.startMs)) {
    const amountMm =
      bucket.amounts.length > 0 ? round1(bucket.amounts.reduce((s, v) => s + v, 0)) : undefined;
    const { condition, text } = pickWorstSymbol(bucket.symbols);
    const probabilityAvailable = bucket.probs.length > 0;
    const probability = probabilityAvailable
      ? clamp(Math.round(Math.max(...bucket.probs)), 0, 100)
      : estimateProbability(amountMm, condition);
    const endMs = bucket.startMs + THREE_HOURS_MS;
    slots.push(
      NormalizedForecastSlotSchema.parse({
        provider: MET_NORWAY_PROVIDER_ID,
        locationId: location.id,
        startTime: toIso(bucket.startMs),
        endTime: toIso(endMs),
        temperature: {
          minC: round1(Math.min(...bucket.temps)),
          maxC: round1(Math.max(...bucket.temps)),
        },
        precipitation: {
          probability,
          ...(amountMm !== undefined ? { amountMm } : {}),
          ...(!probabilityAvailable ? { probabilityAvailable: false } : {}),
        },
        weatherCode: condition,
        weatherText: text,
        ...extrasOf(avg(bucket.humidity), bucket.wind.length ? Math.max(...bucket.wind) : undefined),
        fetchedAt,
      }),
    );
    cursorMs = endMs;
  }

  // 逐小時資料之後的 6 小時區段
  for (const { ms, item } of items) {
    const six = item.data.next_6_hours;
    if (!six || ms < cursorMs || ms + SIX_HOURS_MS > nowMs + MAX_HORIZON_MS) continue;
    const instantTemp = item.data.instant.details.air_temperature;
    const maxC = six.details?.air_temperature_max ?? instantTemp;
    const minC = six.details?.air_temperature_min ?? instantTemp;
    if (maxC === undefined || minC === undefined) continue;
    const { condition, text } = mapMetNorwaySymbol(six.summary?.symbol_code);
    const amountMm = six.details?.precipitation_amount;
    const p = six.details?.probability_of_precipitation;
    slots.push(
      NormalizedForecastSlotSchema.parse({
        provider: MET_NORWAY_PROVIDER_ID,
        locationId: location.id,
        startTime: toIso(ms),
        endTime: toIso(ms + SIX_HOURS_MS),
        temperature: { minC: round1(Math.min(minC, maxC)), maxC: round1(Math.max(minC, maxC)) },
        precipitation: {
          probability: p !== undefined ? clamp(Math.round(p), 0, 100) : estimateProbability(amountMm, condition),
          ...(amountMm !== undefined ? { amountMm: round1(amountMm) } : {}),
          ...(p === undefined ? { probabilityAvailable: false } : {}),
        },
        weatherCode: condition,
        weatherText: text,
        ...extrasOf(
          item.data.instant.details.relative_humidity,
          item.data.instant.details.wind_speed,
        ),
        fetchedAt,
      }),
    );
    cursorMs = ms + SIX_HOURS_MS;
  }

  if (slots.length === 0) {
    throw new MetNorwayProviderError('INVALID_RESPONSE', 'MET Norway response has no usable forecast data');
  }
  return slots;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * MET Norway（挪威氣象局）Locationforecast 2.0。免 API Key，全球經緯度皆可；
 * 但服務條款要求以 User-Agent 識別應用程式（瀏覽器無法設定，獨立 APK 的原生 HTTP 可以）。
 */
export class MetNorwayProvider implements WeatherProvider {
  readonly id = MET_NORWAY_PROVIDER_ID;
  readonly name = MET_NORWAY_PROVIDER_NAME;
  readonly defaultFetchIntervalMinutes: number;

  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => Date;

  constructor(options: MetNorwayProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? MET_NORWAY_DEFAULT_BASE_URL).replace(/\/+$/, '');
    const contact = options.contact?.trim();
    this.userAgent =
      options.userAgent ??
      (contact
        ? `${MET_NORWAY_DEFAULT_USER_AGENT} ${contact}`
        : MET_NORWAY_DEFAULT_USER_AGENT);
    this.timeoutMs = options.timeoutMs ?? MET_NORWAY_DEFAULT_TIMEOUT_MS;
    this.defaultFetchIntervalMinutes =
      options.defaultFetchIntervalMinutes ?? MET_NORWAY_DEFAULT_FETCH_INTERVAL_MINUTES;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? (() => new Date());
  }

  supportsLocation(location: LocationRef): boolean {
    return (
      typeof location.lat === 'number' &&
      Number.isFinite(location.lat) &&
      Math.abs(location.lat) <= 90 &&
      typeof location.lon === 'number' &&
      Number.isFinite(location.lon) &&
      Math.abs(location.lon) <= 180
    );
  }

  getDatasetKey(): string {
    return 'met-norway:locationforecast-2.0-compact';
  }

  async fetchForecast(
    location: LocationRef,
    signal?: AbortSignal,
  ): Promise<NormalizedForecastSlot[]> {
    if (!this.supportsLocation(location)) {
      throw new MetNorwayProviderError(
        'UNSUPPORTED_LOCATION',
        `MET Norway requires valid lat/lon coordinates for location "${location.name}" (${location.id})`,
      );
    }
    // MET 規定座標最多 4 位小數，過多會被拒絕（HTTP 403）
    const url = `${this.baseUrl}/compact?lat=${location.lat!.toFixed(4)}&lon=${location.lon!.toFixed(4)}`;

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = (): void => controller.abort(signal?.reason);
    if (signal) {
      if (signal.aborted) throw new MetNorwayProviderError('ABORTED', 'MET Norway request was aborted');
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timeoutId =
      this.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, this.timeoutMs)
        : undefined;

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': this.userAgent },
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new MetNorwayProviderError(
          'NETWORK_ERROR',
          `MET Norway request timed out after ${this.timeoutMs}ms`,
          { cause: error },
        );
      }
      if (signal?.aborted || isAbortError(error)) {
        throw new MetNorwayProviderError('ABORTED', 'MET Norway request was aborted', { cause: error });
      }
      throw new MetNorwayProviderError(
        'NETWORK_ERROR',
        `MET Norway network error: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }

    if (!response.ok) {
      const hint =
        response.status === 403 || response.status === 429
          ? '（請確認 User-Agent 已識別且請求頻率不要過高）'
          : '';
      throw new MetNorwayProviderError(
        'HTTP_ERROR',
        `MET Norway API responded with HTTP ${response.status} ${response.statusText}${hint}`.trim(),
        { statusCode: response.status },
      );
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      throw new MetNorwayProviderError('INVALID_JSON', 'MET Norway response body is not valid JSON', {
        cause: error,
      });
    }
    const now = this.now();
    return parseMetNorwayForecast(json, location, formatTaipeiIsoTimestamp(now), now.getTime());
  }
}
