import type { WeatherCondition } from '@weather/shared';

export interface MappedMetNorwayCondition {
  condition: WeatherCondition;
  text: string;
}

const TEXT_BY_BASE: Readonly<Record<string, string>> = Object.freeze({
  clearsky: '晴朗',
  fair: '晴時多雲',
  partlycloudy: '多雲時晴',
  cloudy: '陰天',
  fog: '有霧',
  lightrain: '小雨',
  rain: '下雨',
  heavyrain: '大雨',
  lightrainshowers: '短暫小雨',
  rainshowers: '陣雨',
  heavyrainshowers: '強陣雨',
  lightsleet: '小雨夾雪',
  sleet: '雨夾雪',
  heavysleet: '強雨夾雪',
  lightsleetshowers: '短暫雨夾雪',
  sleetshowers: '陣性雨夾雪',
  heavysleetshowers: '強陣性雨夾雪',
  lightsnow: '小雪',
  snow: '下雪',
  heavysnow: '大雪',
  lightsnowshowers: '短暫小雪',
  snowshowers: '陣雪',
  heavysnowshowers: '強陣雪',
});

/** 去除 _day / _night / _polartwilight 後綴 */
export function stripMetNorwaySymbolSuffix(symbolCode: string): string {
  return symbolCode.trim().toLowerCase().replace(/_(day|night|polartwilight)$/, '');
}

/**
 * MET Norway symbol_code 對照（https://api.met.no/weatherapi/weathericon/2.0/documentation）。
 * 含 `andthunder` 者一律視為雷雨；heavy* 視為大雨；其餘降水（雨／雨夾雪／雪）視為降雨。
 */
export function mapMetNorwaySymbol(symbolCode: string | undefined): MappedMetNorwayCondition {
  if (!symbolCode) return { condition: 'unknown', text: '未知' };
  const base = stripMetNorwaySymbolSuffix(symbolCode);
  const thunder = base.includes('thunder');
  const core = base.replace(/(and)?thunder/, '').replace(/^and/, '') || base;
  const text = (TEXT_BY_BASE[core] ?? TEXT_BY_BASE[base] ?? base) + (thunder ? '伴雷' : '');

  if (thunder) return { condition: 'thunderstorm', text };
  if (core === 'clearsky' || core === 'fair') return { condition: 'clear', text };
  if (core === 'partlycloudy') return { condition: 'partly_cloudy', text };
  if (core === 'cloudy') return { condition: 'cloudy', text };
  if (core === 'fog') return { condition: 'fog', text };
  if (core.startsWith('heavy')) return { condition: 'heavy_rain', text };
  if (/(rain|sleet|snow)/.test(core)) return { condition: 'rain', text };
  return { condition: 'unknown', text };
}
