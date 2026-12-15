import { z } from 'zod';

/** 地點模型（台灣 MVP + 未來國際相容） */
export const LocationRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  countryCode: z.string().min(2).default('TW'),
  county: z.string().min(1),
  township: z.string().min(1).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
});

export type LocationRef = z.infer<typeof LocationRefSchema>;

/** 預設關注地區模型（對應 SQLite default_locations） */
export const DefaultLocationSchema = z.object({
  id: z.string().min(1),
  location: LocationRefSchema,
  sortOrder: z.number().int().nonnegative(),
  isPrimary: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type DefaultLocation = z.infer<typeof DefaultLocationSchema>;

/** 穩定天氣現象列舉碼（便於 Web / App / 電子紙等終端渲染） */
export const WEATHER_CONDITIONS = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'rain',
  'heavy_rain',
  'thunderstorm',
  'fog',
  'unknown',
] as const;

export const WeatherConditionSchema = z.enum(WEATHER_CONDITIONS);
export type WeatherCondition = z.infer<typeof WeatherConditionSchema>;

/** 綜合評估信心度等級 */
export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export const ConfidenceLevelSchema = z.enum(CONFIDENCE_LEVELS);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

/** 標準化預報時段（Tier-1 核心：溫度 + 降雨；Tier-2 預留 extras） */
export const NormalizedForecastSlotSchema = z.object({
  provider: z.string().min(1),
  locationId: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  temperature: z.object({
    minC: z.number(),
    maxC: z.number(),
    apparentC: z.number().optional(),
  }),
  precipitation: z.object({
    probability: z.number().min(0).max(100),
    amountMm: z.number().min(0).optional(),
    /** 若來源模型未提供原生降雨機率（例如 Open-Meteo jma_seamless），設為 false */
    probabilityAvailable: z.boolean().optional(),
  }),
  weatherCode: WeatherConditionSchema,
  weatherText: z.string(),
  extras: z
    .object({
      humidity: z.number().min(0).max(100).optional(),
      windSpeedMs: z.number().min(0).optional(),
      uvIndex: z.number().min(0).optional(),
      aqi: z.number().min(0).optional(),
    })
    .optional(),
  fetchedAt: z.string().min(1),
});

export type NormalizedForecastSlot = z.infer<typeof NormalizedForecastSlotSchema>;

/** 行程來源（預留 Google Calendar 選擇性整合） */
export const EventSourceSchema = z.enum(['manual', 'google_calendar']);
export type EventSource = z.infer<typeof EventSourceSchema>;

/** 日曆行程模型 */
export const ScheduleEventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  locationId: z.string().min(1).optional(),
  rawLocationText: z.string().optional(),
  source: EventSourceSchema,
  externalEventId: z.string().min(1).optional(),
  updatedAt: z.string().min(1),
});

export type ScheduleEvent = z.infer<typeof ScheduleEventSchema>;

/** Provider 執行期設定（對應 SQLite provider_configs） */
export const ProviderConfigSchema = z.object({
  providerId: z.string().min(1),
  enabled: z.boolean(),
  fetchIntervalMinutes: z.number().int().positive(),
  weight: z.number().nonnegative(),
  lastFetchedAt: z.string().optional(),
  lastError: z.string().optional(),
});

export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;

/** 綜合摘要計算模式：smart_day（依作息聚焦今日／21:00 後明日，排除無行程深夜 00–06）或 full_range（全查詢區間） */
export const SUMMARY_MODES = ['smart_day', 'full_range'] as const;
export const SummaryModeSchema = z.enum(SUMMARY_MODES);
export type SummaryMode = z.infer<typeof SummaryModeSchema>;

/** 綜合摘要聚焦日別 */
export const SUMMARY_FOCUS_DAYS = ['today', 'tomorrow', 'custom'] as const;
export const SummaryFocusDaySchema = z.enum(SUMMARY_FOCUS_DAYS);
export type SummaryFocusDay = z.infer<typeof SummaryFocusDaySchema>;

/** 綜合摘要實際聚焦範圍中繼資訊（讓 Web Dashboard / 電子紙看板明確呈現主摘要涵蓋時段） */
export const SynthesizedForecastSummaryFocusSchema = z.object({
  mode: SummaryModeSchema,
  targetDay: SummaryFocusDaySchema,
  label: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  excludedOvernight: z.boolean(),
  segmentCount: z.number().int().nonnegative(),
});

export type SynthesizedForecastSummaryFocus = z.infer<
  typeof SynthesizedForecastSummaryFocusSchema
>;

/** API-first 綜合預報精簡摘要（專為電子紙 / Widget / 卡片頂部設計） */
export const SynthesizedForecastSummarySchema = z.object({
  headline: z.string(),
  locationLabel: z.string(),
  tempMinC: z.number(),
  tempMaxC: z.number(),
  apparentTempMinC: z.number().optional(),
  apparentTempMaxC: z.number().optional(),
  maxRainProbability: z.number().min(0).max(100),
  primaryCondition: WeatherConditionSchema,
  umbrellaRecommended: z.boolean(),
  advisories: z.array(z.string()),
  /** 整體多來源背書信心度（可選，向後相容） */
  confidence: ConfidenceLevelSchema.optional(),
  /** 是否存在顯著來源分歧或背書來源觸發非對稱備傘提醒（可選，向後相容） */
  hasDivergence: z.boolean().optional(),
  /** 綜合摘要實際聚焦時段資訊（可選，向後相容） */
  focus: SynthesizedForecastSummaryFocusSchema.optional(),
});

export type SynthesizedForecastSummary = z.infer<typeof SynthesizedForecastSummarySchema>;

/** 單一氣象來源在融合時段內的原始明細（供多來源對比與分歧呈現） */
export const SynthesizedForecastSourceDetailSchema = z.object({
  provider: z.string().min(1),
  temperature: z.object({
    minC: z.number(),
    maxC: z.number(),
    apparentC: z.number().optional(),
  }),
  precipitation: z.object({
    probability: z.number().min(0).max(100),
    amountMm: z.number().min(0).optional(),
    probabilityAvailable: z.boolean().optional(),
  }),
  condition: WeatherConditionSchema,
  weatherText: z.string(),
});

export type SynthesizedForecastSourceDetail = z.infer<
  typeof SynthesizedForecastSourceDetailSchema
>;

/** API-first 綜合預報分時段明細 */
export const SynthesizedForecastSegmentSchema = z.object({
  location: LocationRefSchema,
  sourceType: z.enum(['schedule', 'default']),
  matchedEventTitle: z.string().optional(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  sources: z.array(z.string().min(1)),
  sourceDetails: z.array(SynthesizedForecastSourceDetailSchema).optional(),
  temperature: z.object({
    minC: z.number(),
    maxC: z.number(),
    apparentC: z.number().optional(),
    spreadMinMaxC: z.tuple([z.number(), z.number()]).optional(),
  }),
  precipitation: z.object({
    probability: z.number().min(0).max(100),
    probabilitySpread: z.tuple([z.number(), z.number()]).optional(),
  }),
  condition: WeatherConditionSchema,
  weatherText: z.string(),
  confidence: ConfidenceLevelSchema,
});

export type SynthesizedForecastSegment = z.infer<typeof SynthesizedForecastSegmentSchema>;

/** API-first 綜合預報完整回應 */
export const SynthesizedForecastResponseSchema = z.object({
  generatedAt: z.string().min(1),
  dateRange: z.object({
    start: z.string().min(1),
    end: z.string().min(1),
  }),
  resolvedBy: z.enum(['schedule', 'default', 'mixed']),
  summary: SynthesizedForecastSummarySchema,
  segments: z.array(SynthesizedForecastSegmentSchema),
});

export type SynthesizedForecastResponse = z.infer<typeof SynthesizedForecastResponseSchema>;

/** 健康檢查 API 回應 */
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** 統一 API 錯誤回應格式 */
export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

/** 列表端點回應封裝 */
export const LocationsListResponseSchema = z.object({
  items: z.array(LocationRefSchema),
});
export type LocationsListResponse = z.infer<typeof LocationsListResponseSchema>;

export const DefaultLocationsListResponseSchema = z.object({
  items: z.array(DefaultLocationSchema),
});
export type DefaultLocationsListResponse = z.infer<typeof DefaultLocationsListResponseSchema>;

export const ScheduleEventsListResponseSchema = z.object({
  items: z.array(ScheduleEventSchema),
});
export type ScheduleEventsListResponse = z.infer<typeof ScheduleEventsListResponseSchema>;

export const ProviderConfigsListResponseSchema = z.object({
  items: z.array(ProviderConfigSchema),
});
export type ProviderConfigsListResponse = z.infer<typeof ProviderConfigsListResponseSchema>;

/** 新增預設地區請求 */
export const CreateDefaultLocationRequestSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    location: LocationRefSchema.optional(),
    locationId: z.string().trim().min(1).optional(),
    sortOrder: z.number().int().nonnegative().optional(),
    isPrimary: z.boolean().optional(),
  })
  .refine((data) => data.location !== undefined || data.locationId !== undefined, {
    message: 'Either location or locationId must be provided',
  });

export type CreateDefaultLocationRequest = z.infer<typeof CreateDefaultLocationRequestSchema>;

/** 更新預設地區請求 */
export const UpdateDefaultLocationRequestSchema = z
  .object({
    location: LocationRefSchema.optional(),
    locationId: z.string().trim().min(1).optional(),
    sortOrder: z.number().int().nonnegative().optional(),
    isPrimary: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.location !== undefined ||
      data.locationId !== undefined ||
      data.sortOrder !== undefined ||
      data.isPrimary !== undefined,
    {
      message: 'At least one field must be provided for update',
    },
  );

export type UpdateDefaultLocationRequest = z.infer<typeof UpdateDefaultLocationRequestSchema>;

/** 新增日曆行程請求 */
export const CreateScheduleEventRequestSchema = z.object({
  id: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1),
  startTime: z.string().trim().min(1),
  endTime: z.string().trim().min(1),
  locationId: z.string().trim().min(1).optional(),
  rawLocationText: z.string().trim().optional(),
  source: EventSourceSchema.optional(),
  externalEventId: z.string().trim().min(1).optional(),
});

export type CreateScheduleEventRequest = z.infer<typeof CreateScheduleEventRequestSchema>;

/** 更新日曆行程請求 */
export const UpdateScheduleEventRequestSchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    startTime: z.string().trim().min(1).optional(),
    endTime: z.string().trim().min(1).optional(),
    locationId: z.string().trim().min(1).nullable().optional(),
    rawLocationText: z.string().trim().nullable().optional(),
    source: EventSourceSchema.optional(),
    externalEventId: z.string().trim().min(1).nullable().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.startTime !== undefined ||
      data.endTime !== undefined ||
      data.locationId !== undefined ||
      data.rawLocationText !== undefined ||
      data.source !== undefined ||
      data.externalEventId !== undefined,
    {
      message: 'At least one field must be provided for update',
    },
  );

export type UpdateScheduleEventRequest = z.infer<typeof UpdateScheduleEventRequestSchema>;

/** 更新 Provider 設定請求 */
export const UpdateProviderConfigRequestSchema = z
  .object({
    enabled: z.boolean().optional(),
    fetchIntervalMinutes: z.number().int().positive().optional(),
    weight: z.number().nonnegative().optional(),
  })
  .refine(
    (data) =>
      data.enabled !== undefined ||
      data.fetchIntervalMinutes !== undefined ||
      data.weight !== undefined,
    {
      message: 'At least one field must be provided for update',
    },
  );

export type UpdateProviderConfigRequest = z.infer<typeof UpdateProviderConfigRequestSchema>;

/** 電子紙看板螢幕擺放方向 */
export const EINK_ORIENTATIONS = ['landscape-right', 'landscape-left', 'portrait'] as const;
export const EinkOrientationSchema = z.enum(EINK_ORIENTATIONS);
export type EinkOrientation = z.infer<typeof EinkOrientationSchema>;
