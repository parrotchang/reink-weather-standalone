import { describe, expect, it, vi } from 'vitest';
import { MetNorwayProvider, mapMetNorwaySymbol } from '../src/index.js';

const loc = { id: 'taipei', name: '台北', lat: 25.03312345, lon: 121.56543 } as never;
const NOW = new Date('2026-12-15T00:00:00Z');

function entry(iso: string, opts: { one?: string; six?: boolean; amount?: number } = {}) {
  return {
    time: iso,
    data: {
      instant: { details: { air_temperature: 20, relative_humidity: 70, wind_speed: 3 } },
      ...(opts.one
        ? { next_1_hours: { summary: { symbol_code: opts.one }, details: { precipitation_amount: opts.amount ?? 0 } } }
        : {}),
      ...(opts.six
        ? {
            next_6_hours: {
              summary: { symbol_code: 'cloudy' },
              details: { air_temperature_max: 24, air_temperature_min: 18, precipitation_amount: 0, probability_of_precipitation: 30 },
            },
          }
        : {}),
    },
  };
}

function body() {
  const ts = [];
  for (let h = 0; h < 12; h++) {
    const t = new Date(NOW.getTime() + h * 3600e3).toISOString();
    ts.push(entry(t, { one: h === 4 ? 'heavyrain' : 'clearsky_day', six: true, amount: h === 4 ? 6 : 0 }));
  }
  for (const h of [12, 18, 24]) ts.push(entry(new Date(NOW.getTime() + h * 3600e3).toISOString(), { six: true }));
  return { properties: { timeseries: ts } };
}

describe('MetNorwayProvider', () => {
  it('maps symbols', () => {
    expect(mapMetNorwaySymbol('clearsky_night').condition).toBe('clear');
    expect(mapMetNorwaySymbol('lightrainandthunder').condition).toBe('thunderstorm');
    expect(mapMetNorwaySymbol('heavysleetshowers_day').condition).toBe('heavy_rain');
    expect(mapMetNorwaySymbol('partlycloudy_day').condition).toBe('partly_cloudy');
    expect(mapMetNorwaySymbol(undefined).condition).toBe('unknown');
  });

  it('sends UA, truncates coordinates, and builds 3h + 6h slots', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(body()), { status: 200 }));
    const p = new MetNorwayProvider({ fetchFn: fetchFn as never, contact: 'a@b.c', now: () => NOW });
    const slots = await p.fetchForecast(loc);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('lat=25.0331&lon=121.5654');
    expect((init.headers as Record<string, string>)['User-Agent']).toContain('a@b.c');
    expect(slots.length).toBeGreaterThanOrEqual(4);
    expect(slots.some((s) => s.weatherCode === 'heavy_rain')).toBe(true);
    for (let i = 1; i < slots.length; i++) {
      expect(Date.parse(slots[i]!.startTime)).toBeGreaterThanOrEqual(Date.parse(slots[i - 1]!.endTime));
    }
    expect(slots.every((s) => s.provider === 'met-norway')).toBe(true);
  });

  it('reports HTTP errors', async () => {
    const p = new MetNorwayProvider({ fetchFn: (async () => new Response('x', { status: 403 })) as never });
    await expect(p.fetchForecast(loc)).rejects.toThrow(/403/);
  });
});
