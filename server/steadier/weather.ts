/**
 * Weather for the home screen widget: Adelaide, from Open-Meteo (free, no key,
 * no account). Fixed city point only; the phone's location is never sent.
 * Read on each widget fetch, cached for ten minutes, and never blocks the
 * widget: a slow or failed read just leaves the weather out.
 */
import type { WidgetWeather } from "../../client/src/domain/widget";

const ADELAIDE = { latitude: -34.93, longitude: 138.6 };
const CACHE_MS = 10 * 60_000;
const TIMEOUT_MS = 4000;

export const WEATHER_URL =
  "https://api.open-meteo.com/v1/forecast" +
  `?latitude=${ADELAIDE.latitude}&longitude=${ADELAIDE.longitude}` +
  "&current=temperature_2m,weather_code" +
  "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
  "&timezone=Australia%2FAdelaide&forecast_days=1";

/** WMO weather codes in plain words. */
export function weatherWords(code: number): string {
  if (code === 0) return "Clear";
  if (code === 1) return "Mostly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return code === 61 ? "Light rain" : code === 65 ? "Heavy rain" : "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 95) return "Storm";
  return "";
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

/** Open-Meteo's reply → what the widget shows, or null if it doesn't look right. */
export function parseWeather(body: unknown, at: Date): WidgetWeather | null {
  const b = body as {
    current?: { temperature_2m?: unknown; weather_code?: unknown };
    daily?: { temperature_2m_max?: unknown[]; temperature_2m_min?: unknown[]; precipitation_probability_max?: unknown[] };
  };
  const temp = num(b?.current?.temperature_2m);
  const code = num(b?.current?.weather_code);
  if (temp === null || code === null) return null;
  return {
    at: at.toISOString(),
    temp,
    text: weatherWords(code),
    high: num(b.daily?.temperature_2m_max?.[0]),
    low: num(b.daily?.temperature_2m_min?.[0]),
    rain: num(b.daily?.precipitation_probability_max?.[0]),
  };
}

export type WeatherReader = () => Promise<WidgetWeather | null>;

export function createWeatherReader(
  fetcher: typeof fetch = fetch,
  now: () => Date = () => new Date()
): WeatherReader {
  let cached: WidgetWeather | null = null;
  let cachedAt = 0;
  return async () => {
    const t = now();
    if (cached && t.getTime() - cachedAt < CACHE_MS) return cached;
    try {
      const response = await fetcher(WEATHER_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) return cached;
      const parsed = parseWeather(await response.json(), t);
      if (parsed) {
        cached = parsed;
        cachedAt = t.getTime();
      }
      return parsed ?? cached;
    } catch {
      // Keep the last good reading (the phone shows when it was read).
      return cached;
    }
  };
}

export const readWeather = createWeatherReader();
