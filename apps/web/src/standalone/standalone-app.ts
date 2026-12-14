import {
  CreateDefaultLocationRequestSchema,
  CreateScheduleEventRequestSchema,
  EventSourceSchema,
  SummaryModeSchema,
  TAIWAN_COUNTIES,
  TAIWAN_LOCATIONS,
  TAIWAN_TOWNSHIPS,
  UpdateDefaultLocationRequestSchema,
  UpdateProviderConfigRequestSchema,
  UpdateScheduleEventRequestSchema,
  findTaiwanCountyById,
  findTaiwanCountyByName,
  findTaiwanLocationById,
  findTaiwanTownshipsByCounty,
  type EventSource,
  type HealthResponse,
  type LocationRef,
  type SummaryMode,
} from '@weather/shared';
import { Hono } from 'hono';
import type { WeatherDatabase } from '../../../api/src/db/database.js';
import { ApiError, mapErrorToHttpResponse, parseJsonBody } from '../../../api/src/errors.js';
import { renderKindleWeatherSvg } from '../../../api/src/render/kindle-svg.js';
import type { ForecastService } from '../../../api/src/services/forecast-service.js';
import {
  loadEinkSettings,
  loadProviderSettings,
  sanitizeEinkSettings,
  sanitizeProviderSettings,
  saveEinkSettings,
  type EinkSettings,
  type ProviderSettings,
} from './settings.js';

/**
 * 以系統中文字型為主的字型堆疊。SVG 以 <img> 顯示時只能使用裝置字型，
 * Android（含 Boox / 文石 / 掌閱等電子紙閱讀器）一般皆內建 Noto Sans CJK。
 */
export const EINK_FONT_FAMILY =
  "'Noto Sans TC','Noto Sans CJK TC','Noto Sans CJK JP','Source Han Sans TC','Droid Sans Fallback','PingFang TC',sans-serif";

export interface StandaloneAppDeps {
  db: WeatherDatabase;
  forecastService: ForecastService;
  now: () => Date;
  /** 儲存氣象來源設定後呼叫（由 runtime 重建 Provider 與路由） */
  onProviderSettingsChanged: (previous: ProviderSettings, next: ProviderSettings) => void;
}

function parseRefreshFlag(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

function parseOptionalSummaryMode(value: string | undefined): SummaryMode | undefined {
  if (!value || value.trim() === '') {
    return undefined;
  }
  const parsed = SummaryModeSchema.safeParse(value.trim().toLowerCase());
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_INPUT', `Invalid summaryMode "${value}" (expected smart_day or full_range)`);
  }
  return parsed.data;
}

function parsePositiveHours(value: string | undefined): number | undefined {
  if (!value || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 168) {
    throw new ApiError(400, 'INVALID_INPUT', `Invalid hours "${value}" (expected a positive number up to 168)`);
  }
  return parsed;
}

function resolveLocationInput(input: {
  location?: LocationRef;
  locationId?: string;
}): LocationRef | undefined {
  if (input.location !== undefined) {
    return input.location;
  }
  if (input.locationId !== undefined) {
    const matched = findTaiwanLocationById(input.locationId);
    if (!matched) {
      throw new ApiError(404, 'LOCATION_NOT_FOUND', `Unknown locationId "${input.locationId}"`);
    }
    return matched;
  }
  return undefined;
}

async function readPlainJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    throw new ApiError(400, 'INVALID_INPUT', 'Request body must be valid JSON');
  }
}

/**
 * 免伺服器版 REST API：與 apps/api 的路由契約相同（供既有 Web 前端直接使用），
 * 但移除了 Kindle SSH 控制 / PNG 渲染，改以 `/api/render/eink.svg` 與 `/api/*-settings` 取代。
 * 由 `installStandaloneApi()` 將 `fetch('/api/...')` 導向 `app.fetch`，完全在裝置內執行。
 */
export function createStandaloneApp(deps: StandaloneAppDeps): Hono {
  const { db, forecastService, now } = deps;
  const app = new Hono();

  app.get('/api/health', (c) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: '@weather/standalone',
      timestamp: now().toISOString(),
    };
    return c.json(payload);
  });

  app.get('/api/locations', (c) => {
    const rawLevel = c.req.query('level')?.trim().toLowerCase() || 'county';
    const countyId = c.req.query('countyId')?.trim() || undefined;
    const resolveCounty = (id: string) => {
      const county = findTaiwanCountyById(id) ?? findTaiwanCountyByName(id);
      if (!county) {
        throw new ApiError(404, 'LOCATION_NOT_FOUND', `Unknown county "${id}"`);
      }
      return county;
    };

    if (rawLevel === 'county') {
      return c.json({ items: [...TAIWAN_COUNTIES] });
    }
    if (rawLevel === 'township') {
      return c.json({
        items: countyId ? findTaiwanTownshipsByCounty(resolveCounty(countyId).id) : [...TAIWAN_TOWNSHIPS],
      });
    }
    if (rawLevel === 'all') {
      if (countyId) {
        const county = resolveCounty(countyId);
        return c.json({ items: [county, ...findTaiwanTownshipsByCounty(county.id)] });
      }
      return c.json({ items: [...TAIWAN_LOCATIONS] });
    }
    throw new ApiError(400, 'INVALID_INPUT', `Invalid locations level "${rawLevel}" (expected county, township, or all)`);
  });

  app.get('/api/locations/:countyId/townships', (c) => {
    const countyId = c.req.param('countyId');
    const county = findTaiwanCountyById(countyId) ?? findTaiwanCountyByName(countyId);
    if (!county) {
      throw new ApiError(404, 'LOCATION_NOT_FOUND', `Unknown county "${countyId}"`);
    }
    return c.json({ items: findTaiwanTownshipsByCounty(county.id) });
  });

  // 預設地區
  app.get('/api/default-locations', (c) => c.json({ items: db.defaultLocations.list() }));

  app.post('/api/default-locations', async (c) => {
    const body = await parseJsonBody(c, CreateDefaultLocationRequestSchema);
    const location = resolveLocationInput(body);
    if (!location) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Either location or locationId must be provided');
    }
    const created = db.defaultLocations.create({
      id: body.id,
      location,
      sortOrder: body.sortOrder,
      isPrimary: body.isPrimary,
    });
    return c.json(created, 201);
  });

  app.patch('/api/default-locations/:id', async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateDefaultLocationRequestSchema);
    const location = resolveLocationInput(body);
    const updated = db.defaultLocations.update(id, {
      ...(location !== undefined ? { location } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      ...(body.isPrimary !== undefined ? { isPrimary: body.isPrimary } : {}),
    });
    if (!updated) {
      throw new ApiError(404, 'NOT_FOUND', `Default location "${id}" not found`);
    }
    return c.json(updated);
  });

  app.delete('/api/default-locations/:id', (c) => {
    const id = c.req.param('id');
    if (!db.defaultLocations.delete(id)) {
      throw new ApiError(404, 'NOT_FOUND', `Default location "${id}" not found`);
    }
    return c.body(null, 204);
  });

  // 日曆行程
  app.get('/api/schedule-events', (c) => {
    const startTime = c.req.query('startTime') || undefined;
    const endTime = c.req.query('endTime') || undefined;
    const rawSource = c.req.query('source') || undefined;
    let source: EventSource | undefined;
    if (rawSource !== undefined) {
      const parsedSource = EventSourceSchema.safeParse(rawSource);
      if (!parsedSource.success) {
        throw new ApiError(400, 'INVALID_INPUT', `Invalid event source: "${rawSource}"`);
      }
      source = parsedSource.data;
    }
    return c.json({ items: db.scheduleEvents.list({ startTime, endTime, source }) });
  });

  app.post('/api/schedule-events', async (c) => {
    const body = await parseJsonBody(c, CreateScheduleEventRequestSchema);
    const created = db.scheduleEvents.create({
      id: body.id,
      title: body.title,
      startTime: body.startTime,
      endTime: body.endTime,
      locationId: body.locationId,
      rawLocationText: body.rawLocationText,
      source: body.source,
      externalEventId: body.externalEventId,
    });
    return c.json(created, 201);
  });

  app.patch('/api/schedule-events/:id', async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateScheduleEventRequestSchema);
    const updated = db.scheduleEvents.update(id, {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.startTime !== undefined ? { startTime: body.startTime } : {}),
      ...(body.endTime !== undefined ? { endTime: body.endTime } : {}),
      ...(body.locationId !== undefined ? { locationId: body.locationId } : {}),
      ...(body.rawLocationText !== undefined ? { rawLocationText: body.rawLocationText } : {}),
      ...(body.source !== undefined ? { source: body.source } : {}),
      ...(body.externalEventId !== undefined ? { externalEventId: body.externalEventId } : {}),
    });
    if (!updated) {
      throw new ApiError(404, 'NOT_FOUND', `Schedule event "${id}" not found`);
    }
    return c.json(updated);
  });

  app.delete('/api/schedule-events/:id', (c) => {
    const id = c.req.param('id');
    if (!db.scheduleEvents.delete(id)) {
      throw new ApiError(404, 'NOT_FOUND', `Schedule event "${id}" not found`);
    }
    return c.body(null, 204);
  });

  // 氣象來源設定
  app.get('/api/providers', (c) => c.json({ items: db.providerConfigs.list() }));

  app.patch('/api/providers/:providerId', async (c) => {
    const providerId = c.req.param('providerId');
    const body = await parseJsonBody(c, UpdateProviderConfigRequestSchema);
    const updated = db.providerConfigs.update(providerId, {
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(body.fetchIntervalMinutes !== undefined ? { fetchIntervalMinutes: body.fetchIntervalMinutes } : {}),
      ...(body.weight !== undefined ? { weight: body.weight } : {}),
    });
    if (!updated) {
      throw new ApiError(404, 'NOT_FOUND', `Provider config "${providerId}" not found`);
    }
    return c.json(updated);
  });

  // 綜合預報
  app.get('/api/forecast', async (c) => {
    const forecast = await forecastService.queryForecast({
      startTime: c.req.query('startTime') || undefined,
      endTime: c.req.query('endTime') || undefined,
      locationId: c.req.query('locationId') || undefined,
      refresh: parseRefreshFlag(c.req.query('refresh')),
      summaryMode: parseOptionalSummaryMode(c.req.query('summaryMode')),
      signal: c.req.raw.signal,
    });
    return c.json(forecast);
  });

  // 電子紙看板（SVG；由前端以 <img> 顯示，不需 PNG 轉檔）
  app.get('/api/render/eink.svg', async (c) => {
    const saved = loadEinkSettings();
    const startTime = c.req.query('startTime') || undefined;
    const hours = parsePositiveHours(c.req.query('hours')) ?? saved.hours;
    const orientation = c.req.query('orientation') === 'portrait'
      ? 'portrait'
      : c.req.query('orientation') === 'landscape-right'
        ? 'landscape-right'
        : saved.orientation;
    const baseMs = startTime ? Date.parse(startTime) : now().getTime();
    const endTime = Number.isNaN(baseMs)
      ? undefined
      : new Date(baseMs + hours * 60 * 60 * 1000).toISOString();

    const forecast = await forecastService.queryForecast({
      startTime,
      endTime,
      locationId: c.req.query('locationId') || undefined,
      refresh: parseRefreshFlag(c.req.query('refresh')),
      summaryMode: parseOptionalSummaryMode(c.req.query('summaryMode')) ?? 'smart_day',
      signal: c.req.raw.signal,
    });

    const rendered = renderKindleWeatherSvg(forecast, {
      orientation,
      preview: true,
      fontFamily: EINK_FONT_FAMILY,
    });

    return new Response(rendered.svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Eink-Dimensions': `${rendered.width}x${rendered.height}`,
        'X-Forecast-Generated-At': forecast.generatedAt,
      },
    });
  });

  // 電子紙顯示設定
  app.get('/api/eink-settings', (c) => c.json(loadEinkSettings()));

  app.put('/api/eink-settings', async (c) => {
    const body = await readPlainJson(c.req.raw);
    const next: EinkSettings = sanitizeEinkSettings({ ...loadEinkSettings(), ...(body as Partial<EinkSettings>) });
    saveEinkSettings(next);
    return c.json(next);
  });

  // 氣象來源 API 金鑰與參數（僅儲存於本機）
  app.get('/api/app-settings', (c) => c.json(loadProviderSettings()));

  app.put('/api/app-settings', async (c) => {
    const body = await readPlainJson(c.req.raw);
    const previous = loadProviderSettings();
    const next = sanitizeProviderSettings({ ...previous, ...(body as Partial<ProviderSettings>) });
    deps.onProviderSettingsChanged(previous, next);
    return c.json(next);
  });

  app.notFound((c) =>
    c.json(
      { error: { code: 'NOT_FOUND', message: `Route ${c.req.method} ${c.req.path} not found` } },
      404,
    ),
  );

  app.onError((error, c) => {
    const mapped = mapErrorToHttpResponse(error);
    return c.json(mapped.body, mapped.statusCode);
  });

  return app;
}
