/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'true' 時啟用免伺服器模式（App 內執行 API，用於 Android APK 打包） */
  readonly VITE_STANDALONE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
