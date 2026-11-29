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
