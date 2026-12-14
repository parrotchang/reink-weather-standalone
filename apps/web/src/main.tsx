import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

async function bootstrap(): Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element #root not found');
  }

  // 免伺服器模式：先在裝置內啟動 API（SQLite + 氣象來源），再繪製畫面。
  // 條件式使用 import.meta.env 常數，讓一般（伺服器）建置可把這段整個移除。
  if (import.meta.env.VITE_STANDALONE === 'true') {
    try {
      const { installStandaloneApi } = await import('./standalone/install.js');
      await installStandaloneApi();
    } catch (error) {
      rootElement.textContent = `啟動失敗：${error instanceof Error ? error.message : String(error)}`;
      rootElement.setAttribute('style', 'padding:24px;font:16px sans-serif;color:#000');
      throw error;
    }
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
