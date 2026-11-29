import { describe, expect, it } from "vitest";
import { createWeatherReader, parseWeather, weatherWords } from "./weather";

const BODY = {
  current: { temperature_2m: 18.3, weather_code: 61 },
  daily: { temperature_2m_max: [21.6], temperature_2m_min: [14.2], precipitation_probability_max: [80] },
};
const T = new Date("2026-11-29T06:45:00Z");

describe("widget weather", () => {
  it("turns Open-Meteo's reply into plain words, rounded", () => {
    expect(parseWeather(BODY, T)).toEqual({
      at: T.toISOString(),
      temp: 18,
      text: "Light rain",
      high: 22,
      low: 14,
      rain: 80,
    });
    expect(parseWeather({}, T)).toBeNull();
    expect(weatherWords(2)).toBe("Partly cloudy");
  });

  it("reads once per ten minutes and keeps the last good reading when a read fails", async () => {
    let calls = 0;
    let fail = false;
    let clock = T.getTime();
    const fetcher = (async () => {
      calls++;
      if (fail) throw new Error("offline");
      return new Response(JSON.stringify(BODY), { status: 200 });
    }) as typeof fetch;
    const read = createWeatherReader(fetcher, () => new Date(clock));
    expect((await read())?.temp).toBe(18);
    await read();
    expect(calls).toBe(1);
    clock += 11 * 60_000;
    fail = true;
    expect((await read())?.at).toBe(T.toISOString());
    expect(calls).toBe(2);
  });
});

describe("weather for the app's location", () => {
  it("rounds to 0.1° and refuses anything that isn't a place", async () => {
    const { roundPoint, weatherUrl } = await import("./weather");
    expect(roundPoint("-34.9284", "138.6007")).toEqual({ latitude: -34.9, longitude: 138.6 });
    expect(roundPoint("abc", "1")).toBeNull();
    expect(roundPoint(95, 0)).toBeNull();
    expect(weatherUrl({ latitude: -34.9, longitude: 138.6 })).toContain("latitude=-34.9&longitude=138.6");
  });

  it("caches each point on its own", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(BODY), { status: 200 });
    }) as unknown as typeof fetch;
    const read = createWeatherReader(fetcher, () => T);
    await read({ latitude: -34.9, longitude: 138.6 });
    await read({ latitude: -34.9, longitude: 138.6 });
    await read({ latitude: -35.1, longitude: 138.5 });
    expect(urls).toHaveLength(2);
  });
});
