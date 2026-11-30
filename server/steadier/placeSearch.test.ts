import { describe, expect, it } from "vitest";
import { parseNear, searchPlaces, shortState } from "./placeSearch";

function fakeFetcher(body: unknown, seen: URL[] = []): typeof fetch {
  return (async (url: URL) => {
    seen.push(url);
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
}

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
    expect(seen[0].searchParams.get("addressdetails")).toBe("1");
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

  it("shortens Australian states only", () => {
    expect(shortState("New South Wales")).toBe("NSW");
    expect(shortState("Australian Capital Territory")).toBe("ACT");
    expect(shortState("Canterbury")).toBe("Canterbury");
  });
});
