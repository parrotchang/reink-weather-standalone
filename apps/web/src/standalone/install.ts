import { createStandaloneRuntime } from './runtime.js';

/**
 * 啟動免伺服器模式：在目前頁面內執行整個後端，並攔截 `fetch('/api/...')` 交給它處理。
 * 其他網址（氣象 API）維持原本的 fetch（Android 上為 CapacitorHttp 原生請求）。
 */
export async function installStandaloneApi(): Promise<void> {
  const nativeFetch = window.fetch.bind(window);
  // Capacitor 會保留原始網頁 fetch 於 window.CapacitorWebFetch（CapacitorHttp 啟用後 window.fetch 變成原生 HTTP）
  const originalWebFetch = (window as unknown as { CapacitorWebFetch?: typeof fetch }).CapacitorWebFetch;
  const webFetch: typeof fetch = originalWebFetch ? originalWebFetch.bind(window) : nativeFetch;
  const runtime = await createStandaloneRuntime(nativeFetch, webFetch);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, window.location.href);
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) {
      return runtime.handle(new Request(input, init));
    }
    return nativeFetch(input, init);
  };

  const flush = (): void => runtime.flush();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flush();
    }
  });
  window.addEventListener('pagehide', flush);
}
