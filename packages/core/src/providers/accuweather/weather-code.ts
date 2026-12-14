import type { WeatherCondition } from '@weather/shared';

export interface MappedAccuWeatherCondition {
  condition: WeatherCondition;
  text: string;
}

/**
 * AccuWeather WeatherIcon（1–44）對照表。
 * 參考：https://developer.accuweather.com/weather-icons
 * （白天 1–32、夜間 33–44；未列出的編號回退為 unknown）
 */
const ACCUWEATHER_ICON_MAP: Readonly<Record<number, MappedAccuWeatherCondition>> = Object.freeze({
  1: { condition: 'clear', text: '晴朗' },
  2: { condition: 'clear', text: '大致晴朗' },
  3: { condition: 'partly_cloudy', text: '晴時多雲' },
  4: { condition: 'partly_cloudy', text: '短暫多雲' },
  5: { condition: 'partly_cloudy', text: '薄霧晴空' },
  6: { condition: 'cloudy', text: '多雲' },
  7: { condition: 'cloudy', text: '陰天' },
  8: { condition: 'cloudy', text: '陰霾' },
  11: { condition: 'fog', text: '有霧' },
  12: { condition: 'rain', text: '陣雨' },
  13: { condition: 'rain', text: '多雲有陣雨' },
  14: { condition: 'rain', text: '晴時多雲有陣雨' },
  15: { condition: 'thunderstorm', text: '雷雨' },
  16: { condition: 'thunderstorm', text: '多雲有雷雨' },
  17: { condition: 'thunderstorm', text: '晴時多雲有雷雨' },
  18: { condition: 'rain', text: '下雨' },
  19: { condition: 'rain', text: '短暫飄雪' },
  20: { condition: 'rain', text: '多雲有飄雪' },
  21: { condition: 'rain', text: '晴時多雲有飄雪' },
  22: { condition: 'heavy_rain', text: '下雪' },
  23: { condition: 'heavy_rain', text: '多雲有雪' },
  24: { condition: 'rain', text: '冰' },
  25: { condition: 'rain', text: '冰雹' },
  26: { condition: 'rain', text: '凍雨' },
  29: { condition: 'rain', text: '雨夾雪' },
  30: { condition: 'clear', text: '炎熱' },
  31: { condition: 'clear', text: '寒冷' },
  32: { condition: 'partly_cloudy', text: '有風' },
  33: { condition: 'clear', text: '晴朗' },
  34: { condition: 'clear', text: '大致晴朗' },
  35: { condition: 'partly_cloudy', text: '晴時多雲' },
  36: { condition: 'partly_cloudy', text: '短暫多雲' },
  37: { condition: 'partly_cloudy', text: '薄霧月光' },
  38: { condition: 'cloudy', text: '多雲' },
  39: { condition: 'rain', text: '晴時多雲有陣雨' },
  40: { condition: 'rain', text: '多雲有陣雨' },
  41: { condition: 'thunderstorm', text: '晴時多雲有雷雨' },
  42: { condition: 'thunderstorm', text: '多雲有雷雨' },
  43: { condition: 'rain', text: '多雲有飄雪' },
  44: { condition: 'heavy_rain', text: '多雲有雪' },
});

/** 將 AccuWeather WeatherIcon 編號映射為系統標準 WeatherCondition 與中文描述 */
export function mapAccuWeatherIcon(icon: number | null | undefined): MappedAccuWeatherCondition {
  if (icon === null || icon === undefined || !Number.isFinite(icon)) {
    return { condition: 'unknown', text: '天氣變化' };
  }
  return ACCUWEATHER_ICON_MAP[Math.round(icon)] ?? { condition: 'unknown', text: '天氣變化' };
}
