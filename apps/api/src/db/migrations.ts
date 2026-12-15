import type { DatabaseSync } from 'node:sqlite';
import { formatTaipeiIsoTimestamp } from '@weather/core';
import { runInTransaction } from './transaction.js';

export interface DatabaseMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export const DATABASE_MIGRATIONS: readonly DatabaseMigration[] = [
  {
    version: 1,
    name: '001_initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS default_locations (
        id TEXT PRIMARY KEY,
        location_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        country_code TEXT NOT NULL DEFAULT 'TW',
        county TEXT NOT NULL,
        township TEXT,
        lat REAL,
        lon REAL,
        sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
        is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_default_locations_single_primary
        ON default_locations (is_primary)
        WHERE is_primary = 1;

      CREATE INDEX IF NOT EXISTS idx_default_locations_sort
        ON default_locations (sort_order ASC, created_at ASC);

      CREATE TABLE IF NOT EXISTS schedule_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        start_time_ms INTEGER NOT NULL,
        end_time_ms INTEGER NOT NULL,
        location_id TEXT,
        raw_location_text TEXT,
        source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'google_calendar')),
        external_event_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (end_time_ms > start_time_ms)
      );

      CREATE INDEX IF NOT EXISTS idx_schedule_events_time_range
        ON schedule_events (start_time_ms ASC, end_time_ms ASC);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_schedule_events_external_source_id
        ON schedule_events (source, external_event_id)
        WHERE external_event_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS forecast_cache (
        provider TEXT NOT NULL,
        dataset TEXT NOT NULL,
        location_key TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        expires_at_ms INTEGER NOT NULL,
        PRIMARY KEY (provider, dataset, location_key)
      );

      CREATE INDEX IF NOT EXISTS idx_forecast_cache_expires_at_ms
        ON forecast_cache (expires_at_ms ASC);

      CREATE TABLE IF NOT EXISTS provider_configs (
        provider_id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        fetch_interval_minutes INTEGER NOT NULL CHECK (fetch_interval_minutes > 0),
        weight REAL NOT NULL DEFAULT 1.0 CHECK (weight >= 0),
        last_fetched_at TEXT,
        last_error TEXT,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 4,
    name: '004_drop_kindle_settings',
    sql: `
      DROP TABLE IF EXISTS kindle_settings;
    `,
  },
];

/**
 * 冪等執行所有尚未套用的 SQLite Schema Migrations。
 * 回傳本次新套用的版本號清單。
 */
export function runMigrations(
  db: DatabaseSync,
  now: () => Date = () => new Date(),
): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const appliedVersions = new Set(appliedRows.map((row) => row.version));

  const newlyApplied: number[] = [];
  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of DATABASE_MIGRATIONS) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    runInTransaction(db, () => {
      db.exec(migration.sql);
      insertMigration.run(migration.version, migration.name, formatTaipeiIsoTimestamp(now()));
    });

    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}
