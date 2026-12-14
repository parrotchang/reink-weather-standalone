import { z } from 'zod';

const MeasurementSchema = z
  .object({
    Value: z.number(),
    Unit: z.string().optional(),
    UnitType: z.number().optional(),
  })
  .passthrough();

/** `GET /locations/v1/cities/geoposition/search` 回應（僅取需要欄位） */
export const AccuWeatherGeoPositionSchema = z
  .object({
    Key: z.string().min(1),
    LocalizedName: z.string().optional(),
    EnglishName: z.string().optional(),
  })
  .passthrough();

/** `GET /forecasts/v1/hourly/12hour/{key}?details=true&metric=true` 單筆逐時預報 */
export const AccuWeatherHourlyItemSchema = z
  .object({
    DateTime: z.string().min(1),
    EpochDateTime: z.number().optional(),
    WeatherIcon: z.number(),
    IconPhrase: z.string().optional(),
    HasPrecipitation: z.boolean().optional(),
    IsDaylight: z.boolean().optional(),
    Temperature: MeasurementSchema,
    RealFeelTemperature: MeasurementSchema.optional(),
    PrecipitationProbability: z.number().optional(),
    RainProbability: z.number().optional(),
    TotalLiquid: MeasurementSchema.optional(),
    Rain: MeasurementSchema.optional(),
    RelativeHumidity: z.number().optional(),
    UVIndex: z.number().optional(),
    Wind: z.object({ Speed: MeasurementSchema.optional() }).passthrough().optional(),
  })
  .passthrough();

export const AccuWeatherHourlyResponseSchema = z.array(AccuWeatherHourlyItemSchema);

const DailyHalfSchema = z
  .object({
    Icon: z.number(),
    IconPhrase: z.string().optional(),
    HasPrecipitation: z.boolean().optional(),
    PrecipitationProbability: z.number().optional(),
    RainProbability: z.number().optional(),
    TotalLiquid: MeasurementSchema.optional(),
    Rain: MeasurementSchema.optional(),
    RelativeHumidity: z.object({ Average: z.number().optional() }).passthrough().optional(),
    Wind: z.object({ Speed: MeasurementSchema.optional() }).passthrough().optional(),
  })
  .passthrough();

/** `GET /forecasts/v1/daily/5day/{key}?details=true&metric=true` 單日預報 */
export const AccuWeatherDailyItemSchema = z
  .object({
    Date: z.string().min(1),
    EpochDate: z.number().optional(),
    Temperature: z.object({ Minimum: MeasurementSchema, Maximum: MeasurementSchema }).passthrough(),
    RealFeelTemperature: z
      .object({ Minimum: MeasurementSchema.optional(), Maximum: MeasurementSchema.optional() })
      .passthrough()
      .optional(),
    Day: DailyHalfSchema,
    Night: DailyHalfSchema,
  })
  .passthrough();

export const AccuWeatherDailyResponseSchema = z
  .object({
    DailyForecasts: z.array(AccuWeatherDailyItemSchema),
  })
  .passthrough();

/** AccuWeather 錯誤回應：`{ "Code": "Unauthorized", "Message": "...", "Reference": "..." }` */
export const AccuWeatherErrorResponseSchema = z
  .object({
    Code: z.string(),
    Message: z.string().optional(),
  })
  .passthrough();

export type AccuWeatherHourlyItem = z.infer<typeof AccuWeatherHourlyItemSchema>;
export type AccuWeatherDailyItem = z.infer<typeof AccuWeatherDailyItemSchema>;
