/**
 * Weather from Open-Meteo (free, no key, no account). The widget uses the fixed
 * Adelaide point. The app may send a location rounded to 0.1° (about 10 km),
 * so an exact position never leaves the phone. Cached for ten minutes per
 * point, and never blocks anything: a slow or failed read leaves it out.
 */
import type { WidgetWeather } from "../../client/src/domain/widget";

const ADELAIDE = { latitude: -34.93, longitude: 138.6 };
const CACHE_MS = 10 * 60_000;
const TIMEOUT_MS = 4000;

export interface WeatherPoint {
  latitude: number;
  longitude: number;
}

/** Rounded to 0.1° and range-checked; null when not a real place. */
export function roundPoint(latitude: unknown, longitude: unknown): WeatherPoint | null {
  const lat = typeof latitude === "string" ? Number(latitude) : latitude;
  const lng = typeof longitude === "string" ? Number(longitude) : longitude;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { latitude: Math.round(lat * 10) / 10, longitude: Math.round(lng * 10) / 10 };
}

export function weatherUrl(point: WeatherPoint = ADELAIDE): string {
  return (
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${point.latitude}&longitude=${point.longitude}` +
    "&current=temperature_2m,weather_code" +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
    "&timezone=auto&forecast_days=1"
  );
}

export const WEATHER_URL = weatherUrl();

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

export type WeatherReader = (point?: WeatherPoint) => Promise<WidgetWeather | null>;

const MAX_POINTS = 200;

export function createWeatherReader(
  fetcher: typeof fetch = fetch,
  now: () => Date = () => new Date()
): WeatherReader {
  const cache = new Map<string, { at: number; weather: WidgetWeather }>();
  return async (point = ADELAIDE) => {
    const key = `${point.latitude},${point.longitude}`;
    const t = now();
    const hit = cache.get(key);
    if (hit && t.getTime() - hit.at < CACHE_MS) return hit.weather;
    try {
      const response = await fetcher(weatherUrl(point), { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) return hit?.weather ?? null;
      const parsed = parseWeather(await response.json(), t);
      if (parsed) {
        if (cache.size >= MAX_POINTS && !cache.has(key)) cache.delete(cache.keys().next().value!);
        cache.set(key, { at: t.getTime(), weather: parsed });
      }
      return parsed ?? hit?.weather ?? null;
    } catch {
      // Keep the last good reading (the time it was read is shown).
      return hit?.weather ?? null;
    }
  };
}

export const readWeather = createWeatherReader();
