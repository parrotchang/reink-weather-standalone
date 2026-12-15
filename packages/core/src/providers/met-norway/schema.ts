import { z } from 'zod';

const Num = z.number().finite();

const PeriodSchema = z
  .object({
    summary: z.object({ symbol_code: z.string() }).passthrough().optional(),
    details: z
      .object({
        precipitation_amount: Num.optional(),
        probability_of_precipitation: Num.optional(),
        air_temperature_max: Num.optional(),
        air_temperature_min: Num.optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const MetNorwayTimeseriesItemSchema = z
  .object({
    time: z.string(),
    data: z
      .object({
        instant: z
          .object({
            details: z
              .object({
                air_temperature: Num.optional(),
                relative_humidity: Num.optional(),
                wind_speed: Num.optional(),
              })
              .passthrough(),
          })
          .passthrough(),
        next_1_hours: PeriodSchema.optional(),
        next_6_hours: PeriodSchema.optional(),
        next_12_hours: PeriodSchema.optional(),
      })
      .passthrough(),
  })
  .passthrough();

export const MetNorwayForecastResponseSchema = z
  .object({
    properties: z
      .object({
        timeseries: z.array(MetNorwayTimeseriesItemSchema),
      })
      .passthrough(),
  })
  .passthrough();

export type MetNorwayTimeseriesItem = z.infer<typeof MetNorwayTimeseriesItemSchema>;
