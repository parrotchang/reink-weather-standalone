import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';

// `vite build --mode standalone` → 免伺服器（Android APK）版本，會讀取 .env.standalone
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';

  return {
    // 相對路徑：APK 內以 https://localhost（Capacitor）或 file:// 載入皆可運作
    base: standalone ? './' : '/',
    // 直接內嵌旗標，不依賴（可能漏傳的隱藏檔）.env.standalone
    define: {
      'import.meta.env.VITE_STANDALONE': JSON.stringify(standalone ? 'true' : 'false'),
    },
    plugins: [react()],
    resolve: {
      conditions: ['@weather/source', ...defaultClientConditions],
    },
    build: {
      // 手機 WebView 不需要 sourcemap；輸出到獨立資料夾避免覆蓋伺服器版的 dist
      sourcemap: false,
      outDir: standalone ? 'dist-standalone' : 'dist',
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/@mui') || id.includes('node_modules/@emotion')) {
              return 'mui';
            }
            if (id.includes('node_modules/react')) {
              return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      // 免伺服器模式不需要代理；API 由頁面內的 runtime 處理
      ...(standalone
        ? {}
        : {
            proxy: {
              '/api': {
                target: apiTarget,
                changeOrigin: true,
              },
            },
          }),
    },
  };
});
