import { findTaiwanCountyById, findTaiwanTownshipById } from '@weather/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  createDefaultLocation,
  createScheduleEvent,
  deleteDefaultLocation,
  deleteScheduleEvent,
  fetchApiHealth,
  fetchDefaultLocations,
  fetchForecast,
  fetchLocations,
  fetchProviders,
  fetchScheduleEvents,
  fetchTownshipsByCounty,
  updateDefaultLocation,
  updateProviderConfig,
  updateScheduleEvent,
} from '../src/api.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('@weather/web - API client', () => {
  it('parses valid health response', async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse({
        status: 'ok',
        service: '@weather/api',
        timestamp: '2026-12-11T14:00:00.000Z',
      });

    const data = await fetchApiHealth(mockFetch);
    expect(data.status).toBe('ok');
    expect(data.service).toBe('@weather/api');
  });

  it('throws ApiClientError with structured code or HTTP status fallback on error', async () => {
    const plainErrorFetch: typeof fetch = async () =>
      new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });

    await expect(fetchApiHealth(plainErrorFetch)).rejects.toThrow('HTTP 503 Service Unavailable');

    const jsonErrorFetch: typeof fetch = async () =>
      jsonResponse(
        {
          error: {
            code: 'NO_DEFAULT_LOCATION',
            message: 'No default location configured',
          },
        },
        400,
      );

    try {
      await fetchForecast({}, jsonErrorFetch);
      expect.unreachable('Expected fetchForecast to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      const clientErr = error as ApiClientError;
      expect(clientErr.status).toBe(400);
      expect(clientErr.code).toBe('NO_DEFAULT_LOCATION');
      expect(clientErr.message).toBe('No default location configured');
    }
  });

  it('fetches locations and performs default location CRUD', async () => {
    const taipei = findTaiwanCountyById('tw-taipei')!;
    const defaultLoc = {
      id: 'dl-1',
      location: taipei,
      sortOrder: 0,
      isPrimary: true,
      createdAt: '2026-12-11T10:00:00+08:00',
      updatedAt: '2026-12-11T10:00:00+08:00',
    };

    const locationsFetch = vi.fn<typeof fetch>(async () => jsonResponse({ items: [taipei] }));
    const locations = await fetchLocations(locationsFetch);
    expect(locations).toHaveLength(1);
    expect(locationsFetch).toHaveBeenCalledWith('/api/locations', expect.any(Object));

    const daan = findTaiwanTownshipById('tw-taipei-daan')!;
    const townshipsFetch = vi.fn<typeof fetch>(async () => jsonResponse({ items: [daan] }));
    const townships = await fetchTownshipsByCounty('tw-taipei', townshipsFetch);
    expect(townships).toHaveLength(1);
    expect(townships[0]?.township).toBe('大安區');
    expect(townshipsFetch).toHaveBeenCalledWith(
      '/api/locations/tw-taipei/townships',
      expect.any(Object),
    );

    const listFetch = vi.fn<typeof fetch>(async () => jsonResponse({ items: [defaultLoc] }));
    const list = await fetchDefaultLocations(listFetch);
    expect(list[0]!.id).toBe('dl-1');

    const createFetch = vi.fn<typeof fetch>(async () => jsonResponse(defaultLoc, 201));
    const created = await createDefaultLocation(
      { locationId: 'tw-taipei', isPrimary: true },
      createFetch,
    );
    expect(created.location.id).toBe('tw-taipei');
    expect(createFetch).toHaveBeenCalledWith(
      '/api/default-locations',
      expect.objectContaining({ method: 'POST' }),
    );

    const updateFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ...defaultLoc, sortOrder: 2 }),
    );
    const updated = await updateDefaultLocation('dl-1', { sortOrder: 2 }, updateFetch);
    expect(updated.sortOrder).toBe(2);
    expect(updateFetch).toHaveBeenCalledWith(
      '/api/default-locations/dl-1',
      expect.objectContaining({ method: 'PATCH' }),
    );

    const deleteFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await deleteDefaultLocation('dl-1', deleteFetch);
    expect(deleteFetch).toHaveBeenCalledWith(
      '/api/default-locations/dl-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('performs schedule events CRUD and passes query filters', async () => {
    const sampleEvent = {
      id: 'evt-1',
      title: '台中會議',
      startTime: '2026-12-11T12:00:00+08:00',
      endTime: '2026-12-11T16:00:00+08:00',
      locationId: 'tw-taichung',
      source: 'manual' as const,
      updatedAt: '2026-12-11T10:00:00+08:00',
    };

    const listFetch = vi.fn<typeof fetch>(async () => jsonResponse({ items: [sampleEvent] }));
    const events = await fetchScheduleEvents(
      {
        startTime: '2026-12-11T00:00:00+08:00',
        endTime: '2026-12-12T00:00:00+08:00',
        source: 'manual',
      },
      listFetch,
    );
    expect(events).toHaveLength(1);
    const calledUrl = String(listFetch.mock.calls[0]![0]);
    expect(calledUrl).toContain('/api/schedule-events?');
    expect(calledUrl).toContain('source=manual');

    const createFetch = vi.fn<typeof fetch>(async () => jsonResponse(sampleEvent, 201));
    const created = await createScheduleEvent(
      {
        title: '台中會議',
        startTime: sampleEvent.startTime,
        endTime: sampleEvent.endTime,
        locationId: 'tw-taichung',
      },
      createFetch,
    );
    expect(created.title).toBe('台中會議');

    const patchFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ...sampleEvent, title: '台中簡報' }),
    );
    const patched = await updateScheduleEvent('evt-1', { title: '台中簡報' }, patchFetch);
    expect(patched.title).toBe('台中簡報');

    const deleteFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await deleteScheduleEvent('evt-1', deleteFetch);
    expect(deleteFetch).toHaveBeenCalledWith(
      '/api/schedule-events/evt-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('fetches/updates provider configs and queries synthesized forecast with options', async () => {
    const providerConfig = {
      providerId: 'cwa',
      enabled: true,
      fetchIntervalMinutes: 30,
      weight: 1,
    };

    const listProvidersFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ items: [providerConfig] }),
    );
    const providers = await fetchProviders(listProvidersFetch);
    expect(providers).toHaveLength(1);

    const patchProviderFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ...providerConfig, enabled: false }),
    );
    const updatedProvider = await updateProviderConfig('cwa', { enabled: false }, patchProviderFetch);
    expect(updatedProvider.enabled).toBe(false);

    const taipei = findTaiwanCountyById('tw-taipei')!;
    const forecastPayload = {
      generatedAt: '2026-12-11T10:00:00+08:00',
      dateRange: {
        start: '2026-12-11T12:00:00+08:00',
        end: '2026-12-11T18:00:00+08:00',
      },
      resolvedBy: 'default',
      summary: {
        headline: '臺北市｜18–24°C｜降雨機率 70%，建議攜帶雨具',
        locationLabel: '臺北市',
        tempMinC: 18,
        tempMaxC: 24,
        maxRainProbability: 70,
        primaryCondition: 'rain',
        umbrellaRecommended: true,
        advisories: ['降雨機率偏高，外出建議攜帶雨具'],
      },
      segments: [
        {
          location: taipei,
          sourceType: 'default',
          startTime: '2026-12-11T12:00:00+08:00',
          endTime: '2026-12-11T18:00:00+08:00',
          sources: ['cwa'],
          temperature: { minC: 18, maxC: 24 },
          precipitation: { probability: 70 },
          condition: 'rain',
          weatherText: '多雲短暫陣雨',
          confidence: 'medium',
        },
      ],
    };

    const forecastFetch = vi.fn<typeof fetch>(async () => jsonResponse(forecastPayload));
    const forecast = await fetchForecast(
      { locationId: 'tw-taipei', refresh: true },
      forecastFetch,
    );
    expect(forecast.summary.umbrellaRecommended).toBe(true);
    const forecastUrl = String(forecastFetch.mock.calls[0]![0]);
    expect(forecastUrl).toBe('/api/forecast?locationId=tw-taipei&refresh=true');
  });
});
