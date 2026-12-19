// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { findTaiwanCountyById, findTaiwanTownshipById } from '@weather/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const taipei = findTaiwanCountyById('tw-taipei')!;
const taichung = findTaiwanCountyById('tw-taichung')!;
const daan = findTaiwanTownshipById('tw-taipei-daan')!;
const beitou = findTaiwanTownshipById('tw-taipei-beitou')!;

function createMockBackend() {
  let defaultLocations = [
    {
      id: 'dl-daan',
      location: daan,
      sortOrder: 0,
      isPrimary: true,
      createdAt: '2026-12-11T08:00:00+08:00',
      updatedAt: '2026-12-11T08:00:00+08:00',
    },
    {
      id: 'dl-beitou',
      location: beitou,
      sortOrder: 1,
      isPrimary: false,
      createdAt: '2026-12-11T08:05:00+08:00',
      updatedAt: '2026-12-11T08:05:00+08:00',
    },
  ];

  let scheduleEvents = [
    {
      id: 'evt-1',
      title: '北投客戶簡報',
      startTime: '2026-12-11T14:00:00+08:00',
      endTime: '2026-12-11T17:00:00+08:00',
      locationId: 'tw-taipei-beitou',
      rawLocationText: '北投溫泉路',
      source: 'manual' as const,
      updatedAt: '2026-12-11T09:00:00+08:00',
    },
  ];

  let providers = [
    {
      providerId: 'cwa',
      enabled: true,
      fetchIntervalMinutes: 30,
      weight: 1,
      lastFetchedAt: '2026-12-11T10:00:00+08:00',
    },
  ];

  const requests: Array<{ method: string; url: string; body?: unknown }> = [];

  const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const parsedUrl = new URL(urlStr, 'http://localhost');
    const body =
      typeof init?.body === 'string' && init.body.length > 0
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined;
    requests.push({ method, url: `${parsedUrl.pathname}${parsedUrl.search}`, body });

    if (parsedUrl.pathname === '/api/health') {
      return jsonResponse({
        status: 'ok',
        service: '@weather/api',
        timestamp: '2026-12-11T10:00:00+08:00',
      });
    }

    if (parsedUrl.pathname === '/api/locations') {
      return jsonResponse({ items: [taipei, taichung] });
    }

    if (parsedUrl.pathname === '/api/locations/tw-taipei/townships') {
      return jsonResponse({ items: [daan, beitou] });
    }

    if (parsedUrl.pathname === '/api/locations/tw-taichung/townships') {
      return jsonResponse({ items: [] });
    }

    if (parsedUrl.pathname === '/api/default-locations' && method === 'GET') {
      return jsonResponse({ items: defaultLocations });
    }

    if (parsedUrl.pathname.startsWith('/api/default-locations/') && method === 'PATCH') {
      const id = parsedUrl.pathname.split('/').pop()!;
      defaultLocations = defaultLocations.map((item) => {
        if (item.id !== id) {
          return body?.isPrimary === true ? { ...item, isPrimary: false } : item;
        }
        return {
          ...item,
          ...(typeof body?.isPrimary === 'boolean' ? { isPrimary: body.isPrimary } : {}),
          ...(typeof body?.sortOrder === 'number' ? { sortOrder: body.sortOrder } : {}),
        };
      });
      defaultLocations.sort((a, b) => a.sortOrder - b.sortOrder);
      const updated = defaultLocations.find((item) => item.id === id)!;
      return jsonResponse(updated);
    }

    if (parsedUrl.pathname.startsWith('/api/default-locations/') && method === 'DELETE') {
      const id = parsedUrl.pathname.split('/').pop()!;
      defaultLocations = defaultLocations.filter((item) => item.id !== id);
      return new Response(null, { status: 204 });
    }

    if (parsedUrl.pathname === '/api/schedule-events' && method === 'GET') {
      const source = parsedUrl.searchParams.get('source');
      const items = source ? scheduleEvents.filter((ev) => ev.source === source) : scheduleEvents;
      return jsonResponse({ items });
    }

    if (parsedUrl.pathname.startsWith('/api/schedule-events/') && method === 'PATCH') {
      const id = parsedUrl.pathname.split('/').pop()!;
      scheduleEvents = scheduleEvents.map((ev) =>
        ev.id === id
          ? {
              ...ev,
              ...(typeof body?.title === 'string' ? { title: body.title } : {}),
            }
          : ev,
      );
      return jsonResponse(scheduleEvents.find((ev) => ev.id === id)!);
    }

    if (parsedUrl.pathname === '/api/providers' && method === 'GET') {
      return jsonResponse({ items: providers });
    }

    if (parsedUrl.pathname.startsWith('/api/providers/') && method === 'PATCH') {
      const providerId = parsedUrl.pathname.split('/').pop()!;
      providers = providers.map((p) =>
        p.providerId === providerId
          ? {
              ...p,
              ...(typeof body?.enabled === 'boolean' ? { enabled: body.enabled } : {}),
              ...(typeof body?.fetchIntervalMinutes === 'number'
                ? { fetchIntervalMinutes: body.fetchIntervalMinutes }
                : {}),
              ...(typeof body?.weight === 'number' ? { weight: body.weight } : {}),
            }
          : p,
      );
      return jsonResponse(providers.find((p) => p.providerId === providerId)!);
    }

    if (parsedUrl.pathname === '/api/forecast') {
      const locationId = parsedUrl.searchParams.get('locationId');
      const isBeitouOverride = locationId === 'tw-taipei-beitou';
      const targetLoc = isBeitouOverride ? beitou : daan;
      return jsonResponse({
        generatedAt: '2026-12-11T10:00:00+08:00',
        dateRange: {
          start: '2026-12-11T12:00:00+08:00',
          end: '2026-12-11T18:00:00+08:00',
        },
        resolvedBy: isBeitouOverride ? 'default' : 'mixed',
        summary: {
          headline: isBeitouOverride
            ? '臺北市北投區｜18–20°C｜降雨機率 70%，建議攜帶雨具'
            : '臺北市大安區・北投區｜19–22°C｜降雨機率 60%，建議攜帶雨具',
          locationLabel: targetLoc.name,
          tempMinC: isBeitouOverride ? 18 : 19,
          tempMaxC: isBeitouOverride ? 20 : 22,
          apparentTempMinC: isBeitouOverride ? 16 : 17,
          apparentTempMaxC: isBeitouOverride ? 19 : 21,
          maxRainProbability: isBeitouOverride ? 70 : 60,
          primaryCondition: 'rain',
          umbrellaRecommended: true,
          advisories: [
            '氣象來源對降雨看法分歧（CWA 20% / Open-Meteo 65%），天氣變數較大，建議備用雨具',
          ],
          confidence: 'low',
          hasDivergence: true,
        },
        segments: [
          {
            location: targetLoc,
            sourceType: isBeitouOverride ? 'default' : 'schedule',
            ...(isBeitouOverride ? {} : { matchedEventTitle: '北投客戶簡報' }),
            startTime: '2026-12-11T14:00:00+08:00',
            endTime: '2026-12-11T17:00:00+08:00',
            sources: ['cwa', 'open-meteo'],
            sourceDetails: [
              {
                provider: 'cwa',
                temperature: { minC: 18, maxC: 20, apparentC: 17.5 },
                precipitation: { probability: 20 },
                condition: 'cloudy',
                weatherText: '多雲',
              },
              {
                provider: 'open-meteo',
                temperature: { minC: 17, maxC: 21, apparentC: 17 },
                precipitation: { probability: 65, amountMm: 1.4 },
                condition: 'rain',
                weatherText: '短暫陣雨',
              },
            ],
            temperature: { minC: 18, maxC: 20, apparentC: 17.5, spreadMinMaxC: [17, 21] },
            precipitation: { probability: isBeitouOverride ? 70 : 60, probabilitySpread: [20, 65] },
            condition: 'rain',
            weatherText: '短暫陣雨',
            confidence: 'low',
          },
        ],
      });
    }

    return jsonResponse({ error: { code: 'NOT_FOUND', message: `Unhandled ${urlStr}` } }, 404);
  });

  return { mockFetch, requests };
}

describe('@weather/web - MUI Admin App', () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('renders MUI dashboard with summary, segment details, and quick township comparison', async () => {
    const { mockFetch, requests } = createMockBackend();
    globalThis.fetch = mockFetch;

    render(<App />);

    expect(
      await screen.findByText('臺北市大安區・北投區｜19–22°C｜降雨機率 60%，建議攜帶雨具'),
    ).toBeInTheDocument();
    expect(screen.getByText('API 連線正常')).toBeInTheDocument();
    expect(screen.getByText('建議攜帶雨具')).toBeInTheDocument();
    expect(screen.getByText('行程：北投客戶簡報')).toBeInTheDocument();
    expect(screen.getByText('體感 17–21°C')).toBeInTheDocument();
    expect(screen.getByText('體感 17.5°C')).toBeInTheDocument();
    expect(screen.getByText('來源分歧')).toBeInTheDocument();
    expect(screen.getByText('CWA 20% · Open-Meteo 65% (1.4mm)')).toBeInTheDocument();
    expect(screen.getByText('CWA 18–20° · Open-Meteo 17–21°')).toBeInTheDocument();

    // Carousel: summary is card 1; next button moves to the first segment card
    expect(screen.getByText(/^1 \/ \d+ · 左右滑動切換$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一張' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '下一張' }));
    expect(screen.getByText(/^2 \/ \d+ · 左右滑動切換$/)).toBeInTheDocument();

    // Quick-compare another township in the same county (臺北市北投區)
    fireEvent.click(screen.getByRole('button', { name: '臺北市北投區' }));
    expect(
      await screen.findByText('臺北市北投區｜18–20°C｜降雨機率 70%，建議攜帶雨具'),
    ).toBeInTheDocument();
    expect(requests.some((req) => req.url === '/api/forecast?locationId=tw-taipei-beitou')).toBe(
      true,
    );
  });

  it('manages default locations, edits schedule events, and updates provider config across MUI views', async () => {
    const { mockFetch, requests } = createMockBackend();
    globalThis.fetch = mockFetch;

    render(<App />);
    await screen.findByText('API 連線正常');

    // 1. Navigate to 預設地區 view and reorder / delete
    const nav = screen.getByRole('navigation', { name: '後台導覽選單' });
    fireEvent.click(within(nav).getAllByText('預設地區')[0]!);
    expect(await screen.findByText('已設定預設地區')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上移 臺北市北投區' }));
    await waitFor(() => {
      expect(
        requests.some(
          (req) => req.method === 'PATCH' && req.url === '/api/default-locations/dl-beitou',
        ),
      ).toBe(true);
    });

    // 2. Navigate to 日曆行程 view and edit an existing event
    fireEvent.click(within(nav).getAllByText('日曆行程')[0]!);
    expect(await screen.findByText('北投客戶簡報')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '編輯行程 北投客戶簡報' }));
    const dialog = await screen.findByRole('dialog');
    const titleInput = within(dialog).getByLabelText(/行程標題/);
    fireEvent.change(titleInput, { target: { value: '北投高階簡報' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '儲存變更' }));

    expect(await screen.findByText('北投高階簡報')).toBeInTheDocument();
    expect(
      requests.some(
        (req) =>
          req.method === 'PATCH' &&
          req.url === '/api/schedule-events/evt-1' &&
          (req.body as { title?: string })?.title === '北投高階簡報',
      ),
    ).toBe(true);

    // 3. Navigate to 氣象來源 view and update fetchIntervalMinutes & weight
    fireEvent.click(within(nav).getAllByText('氣象來源')[0]!);
    expect(await screen.findByText('中央氣象署 CWA Open Data')).toBeInTheDocument();

    const intervalInput = screen.getByLabelText('快取更新頻率（分鐘）');
    const weightInput = screen.getByLabelText('綜合評估權重 (weight)');
    fireEvent.change(intervalInput, { target: { value: '45' } });
    fireEvent.change(weightInput, { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存設定' }));

    await waitFor(() => {
      expect(
        requests.some(
          (req) =>
            req.method === 'PATCH' &&
            req.url === '/api/providers/cwa' &&
            (req.body as { fetchIntervalMinutes?: number; weight?: number })
              ?.fetchIntervalMinutes === 45 &&
            (req.body as { weight?: number })?.weight === 1.5,
        ),
      ).toBe(true);
    });
  });
});
