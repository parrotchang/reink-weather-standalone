import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { AccuWeatherProvider, CwaProvider, MetNorwayProvider, OpenMeteoProvider } from '@weather/core';
import { createApp, resolveWebDistDir } from './app.js';
import { createSynthesisEngineFromConfig, loadWeatherAppConfig } from './config.js';
import { createWeatherDatabase } from './db/index.js';
import { DatabaseMaintenanceService } from './services/database-maintenance.js';
import { ForecastService } from './services/forecast-service.js';

function loadEnvIfPresent(): void {
  if (typeof process.loadEnvFile !== 'function') {
    return;
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(currentDir, '../../../.env'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

function parseCorsOrigin(raw: string | undefined): string | string[] | boolean {
  if (!raw || raw.trim() === '') {
    return true;
  }
  const trimmed = raw.trim();
  if (trimmed === 'false') {
    return false;
  }
  if (trimmed === '*' || trimmed === 'true') {
    return true;
  }
  const origins = trimmed
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return origins.length === 1 ? origins[0]! : origins;
}

loadEnvIfPresent();

const appConfig = loadWeatherAppConfig(process.env);
const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST?.trim() || '0.0.0.0';
const db = createWeatherDatabase({ path: process.env.DATABASE_PATH });
const providers = [
  new CwaProvider({
    apiKey: process.env.CWA_API_KEY ?? '',
    townshipForecastMode: appConfig.cwaTownshipMode,
  }),
  new OpenMeteoProvider({
    model: appConfig.openMeteo.model,
    drizzleMaxMm: appConfig.openMeteo.drizzleMaxMm,
  }),
  new AccuWeatherProvider({ apiKey: process.env.ACCUWEATHER_API_KEY ?? '' }),
  new MetNorwayProvider({ contact: process.env.MET_NORWAY_CONTACT ?? '' }),
];
const synthesisEngine = createSynthesisEngineFromConfig(appConfig);
const forecastService = new ForecastService({
  db,
  providers,
  synthesisEngine,
  smartDayFocus: appConfig.synthesis.smartDayFocus,
});
const maintenanceService = new DatabaseMaintenanceService({
  db,
  scheduleEventRetentionDays: appConfig.maintenance.scheduleEventRetentionDays,
});
maintenanceService.start();

const currentDir = dirname(fileURLToPath(import.meta.url));
const webDistDir = resolveWebDistDir({
  envValue: process.env.WEB_DIST_DIR,
  defaultDir: resolve(currentDir, '../../web/dist'),
});

const app = createApp({
  db,
  providers,
  synthesisEngine,
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
  webDistDir,
});

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname,
  },
  (info) => {
    const retentionHint =
      appConfig.maintenance.scheduleEventRetentionDays > 0
        ? `${appConfig.maintenance.scheduleEventRetentionDays}d`
        : 'disabled';
    const webHint = webDistDir ? `enabled (${webDistDir})` : 'disabled';
    console.log(
      `[@weather/api] listening on http://localhost:${info.port} (bind: ${hostname}, db: ${db.path}, web: ${webHint}, manual event retention: ${retentionHint})`,
    );
  },
);

function shutdown(signal: string): void {
  console.log(`[@weather/api] received ${signal}, shutting down...`);
  maintenanceService.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
