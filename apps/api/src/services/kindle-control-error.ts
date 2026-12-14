/** Kindle 遠端控制錯誤型別（獨立檔案，讓瀏覽器端也能不依賴 Node 模組載入 errors.ts） */
export type KindleControlErrorCode =
  | 'KINDLE_CONTROL_DISABLED'
  | 'KINDLE_HOST_NOT_ALLOWED'
  | 'KINDLE_INVALID_CONFIG'
  | 'KINDLE_SSH_TIMEOUT'
  | 'KINDLE_SSH_ERROR';

export class KindleControlError extends Error {
  readonly code: KindleControlErrorCode;
  readonly host?: string;

  constructor(
    code: KindleControlErrorCode,
    message: string,
    options?: { host?: string; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'KindleControlError';
    this.code = code;
    this.host = options?.host;
  }
}
