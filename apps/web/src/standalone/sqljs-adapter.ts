import type { DatabaseSync } from 'node:sqlite';
import initSqlJs, { type Database as RawDatabase, type SqlValue } from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { readStorage, writeStorage } from './storage.js';

const DB_STORAGE_KEY = 'reink-weather.sqlite.v1';
const PERSIST_DEBOUNCE_MS = 800;

type Param = string | number | bigint | boolean | null | undefined | Uint8Array;

function toSqlValue(value: Param): SqlValue {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 以 sql.js（SQLite 編譯為 WebAssembly）實作 `node:sqlite` DatabaseSync 的最小子集合，
 * 讓既有 Repository / Migration 程式碼不需修改即可在手機 WebView 內執行。
 *
 * 支援：`exec(sql)`、`prepare(sql).run/get/all(...positionalParams)`、`close()`。
 * 資料庫內容會在寫入後以 debounce 方式序列化到 localStorage。
 */
export class BrowserSqlite {
  private readonly raw: RawDatabase;
  private persistTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(raw: RawDatabase) {
    this.raw = raw;
    this.raw.run('PRAGMA foreign_keys = ON;');
  }

  exec(sql: string): void {
    this.raw.exec(sql);
    this.markDirty();
  }

  prepare(sql: string): {
    run: (...params: Param[]) => { changes: number; lastInsertRowid: number };
    get: (...params: Param[]) => Record<string, unknown> | undefined;
    all: (...params: Param[]) => Array<Record<string, unknown>>;
  } {
    const raw = this.raw;
    const markDirty = (): void => this.markDirty();
    return {
      run(...params) {
        const stmt = raw.prepare(sql);
        try {
          stmt.run(params.map(toSqlValue));
        } finally {
          stmt.free();
        }
        const changes = raw.getRowsModified();
        markDirty();
        return { changes, lastInsertRowid: 0 };
      },
      get(...params) {
        const stmt = raw.prepare(sql);
        try {
          stmt.bind(params.map(toSqlValue));
          return stmt.step() ? (stmt.getAsObject() as Record<string, unknown>) : undefined;
        } finally {
          stmt.free();
        }
      },
      all(...params) {
        const stmt = raw.prepare(sql);
        try {
          stmt.bind(params.map(toSqlValue));
          const rows: Array<Record<string, unknown>> = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject() as Record<string, unknown>);
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
    };
  }

  markDirty(): void {
    if (this.persistTimer !== undefined) {
      return;
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      this.persistNow();
    }, PERSIST_DEBOUNCE_MS);
  }

  /** 立即序列化資料庫（App 進入背景或關閉前呼叫，避免遺失最後一次寫入） */
  persistNow(): void {
    if (this.persistTimer !== undefined) {
      clearTimeout(this.persistTimer);
      this.persistTimer = undefined;
    }
    try {
      // 注意：sql.js 的 export() 會關閉並重新開啟資料庫，PRAGMA 會被重設
      const bytes = this.raw.export();
      this.raw.run('PRAGMA foreign_keys = ON;');
      writeStorage(DB_STORAGE_KEY, bytesToBase64(bytes));
    } catch (error) {
      console.warn('[standalone] failed to persist database', error);
    }
  }

  close(): void {
    this.persistNow();
    this.raw.close();
  }

  /** 供 Repository 建構子使用（型別上等同 DatabaseSync） */
  asDatabaseSync(): DatabaseSync {
    return this as unknown as DatabaseSync;
  }
}

/**
 * @param webFetch 載入本機打包資源（wasm）用的原生網頁 fetch。
 *   在 Capacitor 啟用 CapacitorHttp 後 window.fetch 會被改為原生 HTTP，無法讀取 App 內的
 *   https://localhost 資源，因此改以 `CapacitorWebFetch`（原始 fetch）自行讀取 wasm 位元組。
 */
export async function openBrowserSqlite(webFetch: typeof fetch): Promise<BrowserSqlite> {
  const wasmResponse = await webFetch(sqlWasmUrl);
  if (!wasmResponse.ok) {
    throw new Error(`無法載入 SQLite 模組（HTTP ${wasmResponse.status}）`);
  }
  const wasmBinary = new Uint8Array(await wasmResponse.arrayBuffer());
  const SQL = await initSqlJs({ wasmBinary });
  const saved = readStorage(DB_STORAGE_KEY);
  let raw: RawDatabase;
  try {
    raw = saved ? new SQL.Database(base64ToBytes(saved)) : new SQL.Database();
  } catch (error) {
    console.warn('[standalone] stored database is corrupt, starting fresh', error);
    raw = new SQL.Database();
  }
  return new BrowserSqlite(raw);
}
