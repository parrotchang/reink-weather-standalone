import {
  NormalizedForecastSlotSchema,
  type LocationRef,
  type NormalizedForecastSlot,
  type WeatherCondition,
} from '@weather/shared';
import type { WeatherProvider } from '../../provider.js';
import { formatTaipeiIsoTimestamp, redactSecret } from '../cwa/cwa-provider.js';
import {
  AccuWeatherDailyResponseSchema,
  AccuWeatherErrorResponseSchema,
  AccuWeatherGeoPositionSchema,
  AccuWeatherHourlyResponseSchema,
} from './schema.js';
import { mapAccuWeatherIcon } from './weather-code.js';

export const ACCUWEATHER_PROVIDER_ID = 'accuweather';
export const ACCUWEATHER_PROVIDER_NAME = 'AccuWeather';
export const ACCUWEATHER_DEFAULT_BASE_URL = 'https://dataservice.accuweather.com';
/**
 * 預設更新頻率（分鐘）。免費方案每日僅 50 次呼叫，每次更新需 2 次（逐時 + 5 日），
 * 180 分鐘 ≈ 每日 16 次／地點，可同時關注 2–3 個地點。
 */
export const ACCUWEATHER_DEFAULT_FETCH_INTERVAL_MINUTES = 180;
export const ACCUWEATHER_DEFAULT_TIMEOUT_MS = 10_000;

export type AccuWeatherProviderErrorCode =
  | 'MISSING_API_KEY'
  | 'UNSUPPORTED_LOCATION'
  | 'LOCATION_NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'HTTP_ERROR'
  | 'INVALID_JSON'
  | 'INVALID_RESPONSE';

export class AccuWeatherProviderError extends Error {
  readonly code: AccuWeatherProviderErrorCode;
  readonly statusCode?: number;

  constructor(
    code: AccuWeatherProviderErrorCode,
    message: string,
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AccuWeatherProviderError';
    this.code = code;
    this.statusCode = options?.statusCode;
  }
}

/** Location Key 快取抽象（獨立 APK 會以 localStorage 持久化，避免重複消耗 API 額度） */
export interface AccuWeatherLocationKeyStore {
  get(cacheKey: string): string | undefined;
  set(cacheKey: string, locationKey: string): void;
}

export interface AccuWeatherProviderOptions {
  apiKey: string;
  baseUrl?: string;
  /** 是否同時抓取 5 日預報（12 小時區段）以涵蓋逐時預報之後的時段；預設 true */
  includeDaily?: boolean;
  defaultFetchIntervalMinutes?: number;
  timeoutMs?: number;
  locationKeyStore?: AccuWeatherLocationKeyStore;
  fetchFn?: typeof fetch;
  now?: () => Date;
}

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
const DAY_START_HOUR = 7;
const NIGHT_START_HOUR = 19;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/;

const CONDITION_SEVERITY: Readonly<Record<WeatherCondition, number>> = Object.freeze({
  thunderstorm: 6,
  heavy_rain: 5,
  rain: 4,
  fog: 3,
  cloudy: 2,
  partly_cloudy: 1,
  clear: 0,
  unknown: -1,
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function average(values: readonly number[]): number | undefined {
  return values.length === 0 ? undefined : values.reduce((s, v) => s + v, 0) / values.length;
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  offsetSeconds: number;
}

function parseLocalParts(raw: string): LocalParts {
  const match = ISO_RE.exec(raw.trim());
  if (!match) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      `Invalid AccuWeather timestamp: "${raw}"`,
    );
  }
  const suffix = match[7];
  let offsetSeconds = 8 * 3600;
  if (suffix === 'Z') {
    offsetSeconds = 0;
  } else if (suffix) {
    const sign = suffix.startsWith('-') ? -1 : 1;
    offsetSeconds = sign * (Number(suffix.slice(1, 3)) * 3600 + Number(suffix.slice(4, 6)) * 60);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    offsetSeconds,
  };
}

function localToEpochMs(parts: LocalParts, hour: number): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, hour, 0, 0) - parts.offsetSeconds * 1000;
}

function formatEpochWithOffset(epochMs: number, offsetSeconds: number): string {
  const shifted = new Date(epochMs + offsetSeconds * 1000);
  const sign = offsetSeconds >= 0 ? '+' : '-';
  const abs = Math.abs(offsetSeconds);
  return (
    `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}` +
    `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}` +
    `${sign}${pad2(Math.floor(abs / 3600))}:${pad2(Math.floor((abs % 3600) / 60))}`
  );
}

/** metric=true 時風速單位為 km/h；轉換為 m/s */
function kmhToMs(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value) ? undefined : round1(Math.max(0, value) / 3.6);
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

function pickWorst(icons: readonly number[]): { condition: WeatherCondition; text: string } {
  let best = { condition: 'unknown' as WeatherCondition, text: '天氣變化' };
  let bestSeverity = -2;
  for (const icon of icons) {
    const mapped = mapAccuWeatherIcon(icon);
    const severity = CONDITION_SEVERITY[mapped.condition];
    if (severity > bestSeverity) {
      bestSeverity = severity;
      best = mapped;
    }
  }
  return best;
}

function buildExtras(input: {
  humidity?: number | undefined;
  windSpeedMs?: number | undefined;
  uvIndex?: number | undefined;
}): { extras: NonNullable<NormalizedForecastSlot['extras']> } | Record<string, never> {
  const extras: NonNullable<NormalizedForecastSlot['extras']> = {};
  if (input.humidity !== undefined) extras.humidity = clamp(Math.round(input.humidity), 0, 100);
  if (input.windSpeedMs !== undefined) extras.windSpeedMs = input.windSpeedMs;
  if (input.uvIndex !== undefined) extras.uvIndex = Math.max(0, input.uvIndex);
  return Object.keys(extras).length > 0 ? { extras } : {};
}

function assertFiniteNumber(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new AccuWeatherProviderError('INVALID_RESPONSE', `AccuWeather ${label} is not finite`);
  }
  return value;
}

/**
 * 將 AccuWeather 12 小時逐時預報聚合為 3 小時區段（對齊 00/03/06/…/21 邊界）。
 * 需以 `details=true&metric=true` 請求，才會有降雨機率、降雨量與體感溫度。
 */
export function parseAccuWeatherHourly(
  rawPayload: unknown,
  location: LocationRef,
  fetchedAt: string,
): NormalizedForecastSlot[] {
  const apiError = AccuWeatherErrorResponseSchema.safeParse(rawPayload);
  if (apiError.success) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      `AccuWeather API error: ${apiError.data.Message ?? apiError.data.Code}`,
    );
  }

  const parsed = AccuWeatherHourlyResponseSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      `AccuWeather hourly schema validation failed: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')}`,
      { cause: parsed.error },
    );
  }

  interface Bucket {
    startMs: number;
    offsetSeconds: number;
    temps: number[];
    apparents: number[];
    probs: number[];
    amounts: number[];
    icons: number[];
    humidity: number[];
    wind: number[];
    uv: number[];
  }
  const buckets = new Map<number, Bucket>();

  for (const item of parsed.data) {
    const parts = parseLocalParts(item.DateTime);
    const startMs = localToEpochMs(parts, Math.floor(parts.hour / 3) * 3);
    let bucket = buckets.get(startMs);
    if (!bucket) {
      bucket = {
        startMs,
        offsetSeconds: parts.offsetSeconds,
        temps: [],
        apparents: [],
        probs: [],
        amounts: [],
        icons: [],
        humidity: [],
        wind: [],
        uv: [],
      };
      buckets.set(startMs, bucket);
    }
    bucket.temps.push(assertFiniteNumber(item.Temperature.Value, 'Temperature'));
    if (item.RealFeelTemperature && Number.isFinite(item.RealFeelTemperature.Value)) {
      bucket.apparents.push(item.RealFeelTemperature.Value);
    }
    if (typeof item.PrecipitationProbability === 'number') {
      bucket.probs.push(item.PrecipitationProbability);
    }
    const liquid = item.TotalLiquid?.Value ?? item.Rain?.Value;
    if (typeof liquid === 'number' && Number.isFinite(liquid)) {
      bucket.amounts.push(Math.max(0, liquid));
    }
    bucket.icons.push(item.WeatherIcon);
    if (typeof item.RelativeHumidity === 'number') bucket.humidity.push(item.RelativeHumidity);
    const wind = kmhToMs(item.Wind?.Speed?.Value);
    if (wind !== undefined) bucket.wind.push(wind);
    if (typeof item.UVIndex === 'number') bucket.uv.push(item.UVIndex);
  }

  const slots: NormalizedForecastSlot[] = [];
  for (const bucket of Array.from(buckets.values()).sort((a, b) => a.startMs - b.startMs)) {
    const amountMm =
      bucket.amounts.length > 0
        ? round2(bucket.amounts.reduce((s, v) => s + v, 0))
        : undefined;
    const { condition, text } = pickWorst(bucket.icons);
    const probabilityAvailable = bucket.probs.length > 0;
    const probability = probabilityAvailable
      ? clamp(Math.round(Math.max(...bucket.probs)), 0, 100)
      : estimateProbability(amountMm, condition);
    const apparent = average(bucket.apparents);

    slots.push(
      NormalizedForecastSlotSchema.parse({
        provider: ACCUWEATHER_PROVIDER_ID,
        locationId: location.id,
        startTime: formatEpochWithOffset(bucket.startMs, bucket.offsetSeconds),
        endTime: formatEpochWithOffset(bucket.startMs + THREE_HOURS_MS, bucket.offsetSeconds),
        temperature: {
          minC: round1(Math.min(...bucket.temps)),
          maxC: round1(Math.max(...bucket.temps)),
          ...(apparent !== undefined ? { apparentC: round1(apparent) } : {}),
        },
        precipitation: {
          probability,
          ...(amountMm !== undefined ? { amountMm } : {}),
          ...(!probabilityAvailable ? { probabilityAvailable: false } : {}),
        },
        weatherCode: condition,
        weatherText: text,
        ...buildExtras({
          humidity: average(bucket.humidity),
          windSpeedMs: bucket.wind.length > 0 ? round1(Math.max(...bucket.wind)) : undefined,
          uvIndex: bucket.uv.length > 0 ? Math.max(...bucket.uv) : undefined,
        }),
        fetchedAt,
      }),
    );
  }

  if (slots.length === 0) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      'AccuWeather hourly response contained no usable data',
    );
  }
  return slots;
}

/**
 * 將 AccuWeather 5 日預報拆為白天（07:00–19:00）與夜間（19:00–隔日 07:00）兩個 12 小時區段。
 * 注意：5 日預報僅提供「整日」最低／最高溫，兩個區段皆使用該日溫度範圍。
 */
export function parseAccuWeatherDaily(
  rawPayload: unknown,
  location: LocationRef,
  fetchedAt: string,
): NormalizedForecastSlot[] {
  const apiError = AccuWeatherErrorResponseSchema.safeParse(rawPayload);
  if (apiError.success) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      `AccuWeather API error: ${apiError.data.Message ?? apiError.data.Code}`,
    );
  }

  const parsed = AccuWeatherDailyResponseSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new AccuWeatherProviderError(
      'INVALID_RESPONSE',
      `AccuWeather daily schema validation failed: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')}`,
      { cause: parsed.error },
    );
  }

  const slots: NormalizedForecastSlot[] = [];
  for (const day of parsed.data.DailyForecasts) {
    const parts = parseLocalParts(day.Date);
    const minC = round1(assertFiniteNumber(day.Temperature.Minimum.Value, 'Temperature.Minimum'));
    const maxC = round1(assertFiniteNumber(day.Temperature.Maximum.Value, 'Temperature.Maximum'));
    const apparentMin = day.RealFeelTemperature?.Minimum?.Value;
    const apparentMax = day.RealFeelTemperature?.Maximum?.Value;
    const apparentC =
      apparentMin !== undefined && apparentMax !== undefined
        ? round1((apparentMin + apparentMax) / 2)
        : undefined;

    const halves = [
      { half: day.Day, startHour: DAY_START_HOUR, endHour: NIGHT_START_HOUR },
      { half: day.Night, startHour: NIGHT_START_HOUR, endHour: 24 + DAY_START_HOUR },
    ] as const;

    for (const { half, startHour, endHour } of halves) {
      const { condition, text } = mapAccuWeatherIcon(half.Icon);
      const liquid = half.TotalLiquid?.Value ?? half.Rain?.Value;
      const amountMm =
        typeof liquid === 'number' && Number.isFinite(liquid) ? round2(Math.max(0, liquid)) : undefined;
      const rawProb = half.PrecipitationProbability ?? half.RainProbability;
      const probabilityAvailable = typeof rawProb === 'number';
      const probability = probabilityAvailable
        ? clamp(Math.round(rawProb), 0, 100)
        : estimateProbability(amountMm, condition);

      slots.push(
        NormalizedForecastSlotSchema.parse({
          provider: ACCUWEATHER_PROVIDER_ID,
          locationId: location.id,
          startTime: formatEpochWithOffset(localToEpochMs(parts, startHour), parts.offsetSeconds),
          endTime: formatEpochWithOffset(localToEpochMs(parts, endHour), parts.offsetSeconds),
          temperature: {
            minC,
            maxC,
            ...(apparentC !== undefined ? { apparentC } : {}),
          },
          precipitation: {
            probability,
            ...(amountMm !== undefined ? { amountMm } : {}),
            ...(!probabilityAvailable ? { probabilityAvailable: false } : {}),
          },
          weatherCode: condition,
          weatherText: text,
          ...buildExtras({
            humidity: half.RelativeHumidity?.Average,
            windSpeedMs: kmhToMs(half.Wind?.Speed?.Value),
          }),
          fetchedAt,
        }),
      );
    }
  }

  return slots.sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
}

/**
 * 銜接逐時（3 小時）與 5 日（12 小時）區段：僅保留結束時間晚於逐時最後結束時間的區段，
 * 若跨越銜接點則將起始時間裁切到銜接點，確保時間軸連續不重疊。
 */
export function mergeAccuWeatherSlots(
  hourlySlots: readonly NormalizedForecastSlot[],
  dailySlots: readonly NormalizedForecastSlot[],
): NormalizedForecastSlot[] {
  if (hourlySlots.length === 0) {
    return [...dailySlots].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  }
  let lastHourly = hourlySlots[0]!;
  let maxEndMs = Date.parse(lastHourly.endTime);
  for (const slot of hourlySlots) {
    const endMs = Date.parse(slot.endTime);
    if (endMs > maxEndMs) {
      maxEndMs = endMs;
      lastHourly = slot;
    }
  }

  const tail: NormalizedForecastSlot[] = [];
  for (const slot of dailySlots) {
    if (Date.parse(slot.endTime) <= maxEndMs) continue;
    tail.push(
      Date.parse(slot.startTime) < maxEndMs ? { ...slot, startTime: lastHourly.endTime } : slot,
    );
  }

  return [...hourlySlots, ...tail].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * AccuWeather 氣象資料來源（需自行申請 API Key；支援全球經緯度地點）。
 * 流程：經緯度 → Location Key（快取）→ 12 小時逐時 + 5 日預報。
 */
export class AccuWeatherProvider implements WeatherProvider {
  readonly id = ACCUWEATHER_PROVIDER_ID;
  readonly name = ACCUWEATHER_PROVIDER_NAME;
  readonly defaultFetchIntervalMinutes: number;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly includeDaily: boolean;
  private readonly timeoutMs: number;
  private readonly keyStore: AccuWeatherLocationKeyStore | undefined;
  private readonly memoryKeys = new Map<string, string>();
  private readonly fetchFn: typeof fetch;
  private readonly now: () => Date;

  constructor(options: AccuWeatherProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? ACCUWEATHER_DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.includeDaily = options.includeDaily ?? true;
    this.timeoutMs = options.timeoutMs ?? ACCUWEATHER_DEFAULT_TIMEOUT_MS;
    this.defaultFetchIntervalMinutes =
      options.defaultFetchIntervalMinutes ?? ACCUWEATHER_DEFAULT_FETCH_INTERVAL_MINUTES;
    this.keyStore = options.locationKeyStore;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? (() => new Date());
  }

  /** 未設定 API Key 時視為不支援，避免每次預報都產生必然失敗的請求 */
  supportsLocation(location: LocationRef): boolean {
    return (
      this.apiKey.length > 0 &&
      typeof location.lat === 'number' &&
      Number.isFinite(location.lat) &&
      Math.abs(location.lat) <= 90 &&
      typeof location.lon === 'number' &&
      Number.isFinite(location.lon) &&
      Math.abs(location.lon) <= 180
    );
  }

  getDatasetKey(): string {
    return this.includeDaily ? 'accuweather:12h+5d' : 'accuweather:12h';
  }

  private locationCacheKey(location: LocationRef): string {
    return `${location.lat!.toFixed(3)},${location.lon!.toFixed(3)}`;
  }

  private buildUrl(path: string, params: Record<string, string>): string {
    const url = new URL(`${this.baseUrl}${path}`);
    url.searchParams.set('apikey', this.apiKey);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  private async requestJson(url: string, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = (): void => controller.abort(signal?.reason);

    if (signal) {
      if (signal.aborted) {
        throw new AccuWeatherProviderError('ABORTED', 'AccuWeather request was aborted');
      }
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
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new AccuWeatherProviderError(
          'NETWORK_ERROR',
          `AccuWeather request timed out after ${this.timeoutMs}ms`,
          { cause: error },
        );
      }
      if (signal?.aborted || isAbortError(error)) {
        throw new AccuWeatherProviderError('ABORTED', 'AccuWeather request was aborted', {
          cause: error,
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new AccuWeatherProviderError(
        'NETWORK_ERROR',
        `AccuWeather network error: ${redactSecret(message, this.apiKey)}`,
        { cause: error },
      );
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }

    if (!response.ok) {
      let detail = '';
      try {
        const body: unknown = await response.json();
        const parsedError = AccuWeatherErrorResponseSchema.safeParse(body);
        if (parsedError.success) {
          detail = `: ${parsedError.data.Message ?? parsedError.data.Code}`;
        }
      } catch {
        // 非 JSON 錯誤內容，僅回報 HTTP 狀態
      }
      throw new AccuWeatherProviderError(
        'HTTP_ERROR',
        redactSecret(
          `AccuWeather API responded with HTTP ${response.status} ${response.statusText}${detail}`.trim(),
          this.apiKey,
        ),
        { statusCode: response.status },
      );
    }

    try {
      return await response.json();
    } catch (error) {
      throw new AccuWeatherProviderError(
        'INVALID_JSON',
        'AccuWeather response body is not valid JSON',
        { cause: error },
      );
    }
  }

  private async resolveLocationKey(location: LocationRef, signal?: AbortSignal): Promise<string> {
    const cacheKey = this.locationCacheKey(location);
    const cached = this.memoryKeys.get(cacheKey) ?? this.keyStore?.get(cacheKey);
    if (cached) {
      this.memoryKeys.set(cacheKey, cached);
      return cached;
    }

    const raw = await this.requestJson(
      this.buildUrl('/locations/v1/cities/geoposition/search', {
        q: `${location.lat},${location.lon}`,
        language: 'en-us',
      }),
      signal,
    );
    const parsed = AccuWeatherGeoPositionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AccuWeatherProviderError(
        'LOCATION_NOT_FOUND',
        `AccuWeather could not resolve a location key for "${location.name}"`,
        { cause: parsed.error },
      );
    }
    this.memoryKeys.set(cacheKey, parsed.data.Key);
    this.keyStore?.set(cacheKey, parsed.data.Key);
    return parsed.data.Key;
  }

  async fetchForecast(
    location: LocationRef,
    signal?: AbortSignal,
  ): Promise<NormalizedForecastSlot[]> {
    if (!this.apiKey) {
      throw new AccuWeatherProviderError(
        'MISSING_API_KEY',
        'AccuWeather API key is not configured',
      );
    }
    if (!this.supportsLocation(location)) {
      throw new AccuWeatherProviderError(
        'UNSUPPORTED_LOCATION',
        `AccuWeather requires valid lat/lon coordinates for location "${location.name}" (${location.id})`,
      );
    }

    const locationKey = await this.resolveLocationKey(location, signal);
    const params = { details: 'true', metric: 'true', language: 'en-us' };
    const encodedKey = encodeURIComponent(locationKey);

    const [hourlyResult, dailyResult] = await Promise.allSettled([
      this.requestJson(this.buildUrl(`/forecasts/v1/hourly/12hour/${encodedKey}`, params), signal),
      this.includeDaily
        ? this.requestJson(this.buildUrl(`/forecasts/v1/daily/5day/${encodedKey}`, params), signal)
        : Promise.resolve(undefined),
    ]);

    const fetchedAt = formatTaipeiIsoTimestamp(this.now());
    let hourlySlots: NormalizedForecastSlot[] = [];
    let dailySlots: NormalizedForecastSlot[] = [];
    let firstError: unknown;

    if (hourlyResult.status === 'fulfilled') {
      try {
        hourlySlots = parseAccuWeatherHourly(hourlyResult.value, location, fetchedAt);
      } catch (error) {
        firstError ??= error;
      }
    } else {
      firstError ??= hourlyResult.reason;
    }

    if (this.includeDaily) {
      if (dailyResult.status === 'fulfilled') {
        try {
          dailySlots = parseAccuWeatherDaily(dailyResult.value, location, fetchedAt);
        } catch (error) {
          firstError ??= error;
        }
      } else {
        firstError ??= dailyResult.reason;
      }
    }

    const merged = mergeAccuWeatherSlots(hourlySlots, dailySlots);
    if (merged.length === 0) {
      throw firstError instanceof Error
        ? firstError
        : new AccuWeatherProviderError('INVALID_RESPONSE', 'AccuWeather returned no usable data');
    }
    // 其中一個端點失敗（例如方案不含逐時預報）時，以另一個端點的資料優雅降級
    return merged;
  }
}
