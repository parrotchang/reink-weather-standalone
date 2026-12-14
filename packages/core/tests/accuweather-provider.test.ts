import { findTaiwanCountyById } from '@weather/shared';
import { describe, expect, it } from 'vitest';
import {
  AccuWeatherProvider,
  AccuWeatherProviderError,
  mapAccuWeatherIcon,
  mergeAccuWeatherSlots,
  parseAccuWeatherDaily,
  parseAccuWeatherHourly,
} from '../src/index.js';

const taipei = findTaiwanCountyById('tw-taipei')!;
const FETCHED_AT = '2026-12-13T22:44:00+08:00';

function hourlyItem(dateTime: string, overrides: Record<string, unknown> = {}) {
  return {
    DateTime: dateTime,
    WeatherIcon: 7,
    Temperature: { Value: 18, Unit: 'C', UnitType: 17 },
    RealFeelTemperature: { Value: 17 },
    PrecipitationProbability: 10,
    TotalLiquid: { Value: 0 },
    RelativeHumidity: 80,
    Wind: { Speed: { Value: 18 } },
    ...overrides,
  };
}

function dailyPayload(dates: string[]) {
  return {
    DailyForecasts: dates.map((Date) => ({
      Date,
      Temperature: { Minimum: { Value: 14 }, Maximum: { Value: 21 } },
      Day: { Icon: 14, PrecipitationProbability: 60, TotalLiquid: { Value: 2.1 } },
      Night: { Icon: 35, PrecipitationProbability: 10 },
    })),
  };
}

describe('mapAccuWeatherIcon', () => {
  it('maps day/night icons to standard conditions', () => {
    expect(mapAccuWeatherIcon(1).condition).toBe('clear');
    expect(mapAccuWeatherIcon(12).condition).toBe('rain');
    expect(mapAccuWeatherIcon(15).condition).toBe('thunderstorm');
    expect(mapAccuWeatherIcon(35).condition).toBe('partly_cloudy');
    expect(mapAccuWeatherIcon(999).condition).toBe('unknown');
    expect(mapAccuWeatherIcon(undefined).condition).toBe('unknown');
  });
});

describe('parseAccuWeatherHourly', () => {
  it('aggregates hourly rows into 3-hour buckets and converts wind to m/s', () => {
    const slots = parseAccuWeatherHourly(
      [
        hourlyItem('2026-12-13T21:00:00+08:00'),
        hourlyItem('2026-12-13T22:00:00+08:00', {
          WeatherIcon: 12,
          PrecipitationProbability: 70,
          TotalLiquid: { Value: 1.2 },
          Temperature: { Value: 20 },
        }),
        hourlyItem('2026-12-14T00:00:00+08:00'),
      ],
      taipei,
      FETCHED_AT,
    );

    expect(slots).toHaveLength(2);
    expect(slots[0]).toMatchObject({
      provider: 'accuweather',
      startTime: '2026-12-13T21:00:00+08:00',
      endTime: '2026-12-14T00:00:00+08:00',
      weatherCode: 'rain',
      temperature: { minC: 18, maxC: 20 },
      precipitation: { probability: 70, amountMm: 1.2 },
      extras: { windSpeedMs: 5 },
    });
    expect(slots[1]!.startTime).toBe('2026-12-14T00:00:00+08:00');
  });

  it('throws on API error payloads', () => {
    expect(() =>
      parseAccuWeatherHourly({ Code: 'Unauthorized', Message: 'Invalid key' }, taipei, FETCHED_AT),
    ).toThrow(AccuWeatherProviderError);
  });
});

describe('parseAccuWeatherDaily / mergeAccuWeatherSlots', () => {
  it('splits a day into 07-19 and 19-07 slots', () => {
    const slots = parseAccuWeatherDaily(dailyPayload(['2026-12-14T07:00:00+08:00']), taipei, FETCHED_AT);
    expect(slots.map((s) => [s.startTime, s.endTime])).toEqual([
      ['2026-12-14T07:00:00+08:00', '2026-12-14T19:00:00+08:00'],
      ['2026-12-14T19:00:00+08:00', '2026-12-15T07:00:00+08:00'],
    ]);
    expect(slots[0]!.precipitation.probability).toBe(60);
    expect(slots[0]!.weatherCode).toBe('rain');
  });

  it('keeps the timeline continuous when merging with hourly slots', () => {
    const hourly = parseAccuWeatherHourly(
      [hourlyItem('2026-12-14T06:00:00+08:00'), hourlyItem('2026-12-14T09:00:00+08:00')],
      taipei,
      FETCHED_AT,
    );
    const daily = parseAccuWeatherDaily(dailyPayload(['2026-12-14T07:00:00+08:00']), taipei, FETCHED_AT);
    const merged = mergeAccuWeatherSlots(hourly, daily);

    // hourly ends 12:00 → daytime slot (07–19) is clipped to start at 12:00
    expect(merged.map((s) => s.startTime)).toEqual([
      '2026-12-14T06:00:00+08:00',
      '2026-12-14T09:00:00+08:00',
      '2026-12-14T12:00:00+08:00',
      '2026-12-14T19:00:00+08:00',
    ]);
  });
});

describe('AccuWeatherProvider', () => {
  function createFetch(calls: string[], failHourly = false): typeof fetch {
    return (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/locations/')) {
        return new Response(JSON.stringify({ Key: '315078' }), { status: 200 });
      }
      if (url.includes('/hourly/')) {
        return failHourly
          ? new Response(JSON.stringify({ Code: 'Forbidden', Message: 'plan' }), {
              status: 403,
              statusText: 'Forbidden',
            })
          : new Response(JSON.stringify([hourlyItem('2026-12-13T23:00:00+08:00')]), { status: 200 });
      }
      return new Response(JSON.stringify(dailyPayload(['2026-12-14T07:00:00+08:00'])), {
        status: 200,
      });
    }) as typeof fetch;
  }

  it('does not support locations when the API key is missing', () => {
    expect(new AccuWeatherProvider({ apiKey: '' }).supportsLocation(taipei)).toBe(false);
    expect(new AccuWeatherProvider({ apiKey: 'k' }).supportsLocation(taipei)).toBe(true);
  });

  it('resolves the location key once and caches it', async () => {
    const calls: string[] = [];
    const provider = new AccuWeatherProvider({
      apiKey: 'k',
      fetchFn: createFetch(calls),
      now: () => new Date('2026-12-13T22:44:00+08:00'),
    });
    await provider.fetchForecast(taipei);
    await provider.fetchForecast(taipei);
    expect(calls.filter((url) => url.includes('/locations/'))).toHaveLength(1);
    expect(calls.filter((url) => url.includes('/hourly/'))).toHaveLength(2);
  });

  it('degrades to daily slots when hourly is unavailable and redacts the key on errors', async () => {
    const provider = new AccuWeatherProvider({
      apiKey: 'SECRET',
      fetchFn: createFetch([], true),
    });
    const slots = await provider.fetchForecast(taipei);
    expect(slots.length).toBeGreaterThan(0);

    const failing = new AccuWeatherProvider({
      apiKey: 'SECRET',
      fetchFn: (async () =>
        new Response(JSON.stringify({ Code: 'Unauthorized', Message: 'bad SECRET' }), {
          status: 401,
          statusText: 'Unauthorized',
        })) as typeof fetch,
    });
    await expect(failing.fetchForecast(taipei)).rejects.toThrow(/\[REDACTED\]/);
  });
});
