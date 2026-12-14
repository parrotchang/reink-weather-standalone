/** 是否為免伺服器（獨立 APK）建置；由 `vite --mode standalone` 載入 `.env.standalone` 設定 */
export const IS_STANDALONE: boolean = import.meta.env.VITE_STANDALONE === 'true';
