import { describe, expect, it } from "vitest";
import { parseNear, searchPlaces, shortState } from "./placeSearch";

function fakeFetcher(body: unknown, seen: URL[] = [], reverse: unknown = { address: { country_code: "au", state: "South Australia" } }): typeof fetch {
  return (async (url: URL) => {
    seen.push(url);
    return new Response(JSON.stringify(url.pathname.endsWith("/reverse") ? reverse : body), { status: 200 });
  }) as unknown as typeof fetch;
}

const search = (seen: URL[]) => seen.find(u => u.pathname.endsWith("/search"))!;

describe("searchPlaces", () => {
  it("tells two Kingstons apart by suburb, state and postcode", async () => {
    const seen: URL[] = [];
    const results = await searchPlaces(
      "Kingston",
      parseNear("-34.93,138.60"),
      fakeFetcher(
        [
          {
            name: "Kingston Park",
            display_name: "Kingston Park, City of Holdfast Bay, South Australia, 5049, Australia",
            lat: "-35.0360",
            lon: "138.5160",
            address: {
              suburb: "Kingston Park",
              city: "Adelaide",
              city_district: "City of Holdfast Bay",
              state: "South Australia",
              postcode: "5049",
            },
          },
          {
            name: "Kingston",
            display_name: "Kingston, Kingborough, Tasmania, 7050, Australia",
            lat: "-42.9750",
            lon: "147.3080",
            address: {
              town: "Kingston",
              municipality: "Kingborough",
              state: "Tasmania",
              postcode: "7050",
            },
          },
        ],
        seen
      )
    );
    expect(search(seen).searchParams.get("addressdetails")).toBe("1");
    expect(search(seen).searchParams.get("countrycodes")).toBe("au");
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      name: "Kingston Park",
      suburb: "Kingston Park",
      state: "SA",
      stateName: "South Australia",
      postcode: "5049",
      area: "City of Holdfast Bay",
      distanceKm: 14,
    });
    expect(results[1]).toMatchObject({
      suburb: "Kingston",
      state: "TAS",
      postcode: "7050",
      area: "Kingborough",
    });
    expect(results[1].distanceKm).toBeGreaterThan(1000);
  });

  it("keeps working when there are no address details", async () => {
    const results = await searchPlaces(
      "Somewhere",
      null,
      fakeFetcher([{ display_name: "Somewhere, Far away", lat: "-34.9", lon: "138.6" }])
    );
    expect(results[0]).toMatchObject({ name: "Somewhere", address: "Somewhere, Far away" });
    expect(results[0].suburb).toBeUndefined();
    expect(results[0].distanceKm).toBe(3);
  });

  it("searches only the country you're in, your own state first; Australia and SA when location is off", async () => {
    const tas = { name: "Mitre 10", display_name: "Mitre 10, Hobart, Tasmania, Australia", lat: "-42.88", lon: "147.32", address: { state: "Tasmania" } };
    const sa = { name: "Mitre 10", display_name: "Mitre 10, Mile End, South Australia, Australia", lat: "-34.92", lon: "138.57", address: { state: "South Australia" } };
    const off: URL[] = [];
    const results = await searchPlaces("Mitre 10", null, fakeFetcher([tas, sa], off));
    expect(off).toHaveLength(1);
    expect(search(off).searchParams.get("countrycodes")).toBe("au");
    expect(results.map(r => r.state)).toEqual(["SA", "TAS"]);

    // In New Zealand: New Zealand only, worked out from where the phone is.
    const nz: URL[] = [];
    await searchPlaces("Mitre 10", parseNear("-36.85,174.76"), fakeFetcher([], nz, { address: { country_code: "nz", state: "Auckland" } }));
    expect(search(nz).searchParams.get("countrycodes")).toBe("nz");

    // The country lookup fails: inside Australia still means Australia.
    const broken = (async (url: URL) =>
      url.pathname.endsWith("/reverse") ? new Response("no", { status: 503 }) : new Response("[]", { status: 200 })) as unknown as typeof fetch;
    const seenBroken: URL[] = [];
    await searchPlaces("x", parseNear("-31.95,115.86"), (async (url: URL) => { seenBroken.push(url); return broken(url); }) as unknown as typeof fetch);
    expect(search(seenBroken).searchParams.get("countrycodes")).toBe("au");
  });

  it("shortens Australian states only", () => {
    expect(shortState("New South Wales")).toBe("NSW");
    expect(shortState("Australian Capital Territory")).toBe("ACT");
    expect(shortState("Canterbury")).toBe("Canterbury");
  });
});
