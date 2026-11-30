/**
 * Address search for saved places, through OpenStreetMap Nominatim.
 * Only the typed search text (and an optional rough area to search near)
 * is sent; nothing is stored.
 */
export interface PlaceSearchResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** Suburb, town or locality, e.g. "Kingston Park". */
  suburb?: string;
  /** "SA", "VIC" … for Australian states; otherwise the full name. */
  state?: string;
  /** Full state name, e.g. "South Australia". */
  stateName?: string;
  postcode?: string;
  /** Council or district, e.g. "City of Holdfast Bay". */
  area?: string;
  /** Whole km from the search centre. */
  distanceKm?: number;
}

const AU_STATES: Record<string, string> = {
  "south australia": "SA",
  victoria: "VIC",
  "new south wales": "NSW",
  queensland: "QLD",
  tasmania: "TAS",
  "western australia": "WA",
  "northern territory": "NT",
  "australian capital territory": "ACT",
};

/** Australian state abbreviation, or the name as given. */
export function shortState(state: string): string {
  return AU_STATES[state.trim().toLowerCase()] ?? state.trim();
}

function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function text(value: unknown, max = 120): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Adelaide CBD: default search bias. */
const ADELAIDE = "-34.9285,138.6007";

export function parseNear(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = value.match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // Round to about 1 km: enough to rank results, not a precise location.
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

export async function searchPlaces(
  query: string,
  near: string | null,
  fetcher: typeof fetch = fetch
): Promise<PlaceSearchResult[]> {
  const base = (process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
  const [lat, lng] = (near ?? ADELAIDE).split(",").map(Number);
  const url = new URL(`${base}/search`);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "1");
  // Prefer results within roughly 50 km, without excluding others.
  url.searchParams.set("viewbox", `${lng - 0.5},${lat + 0.5},${lng + 0.5},${lat - 0.5}`);
  url.searchParams.set("bounded", "0");
  const response = await fetcher(url, {
    headers: {
      // Nominatim's usage policy requires an identifying User-Agent.
      "User-Agent": `Steadier self-hosted (${process.env.PUBLIC_ORIGIN ?? "unknown"})`,
      "Accept-Language": "en",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("MAPS_FAILED");
  const body = (await response.json()) as {
    name?: string;
    display_name?: string;
    lat?: string;
    lon?: string;
    address?: Record<string, unknown>;
  }[];
  if (!Array.isArray(body)) throw new Error("MAPS_FAILED");
  return body
    .map(r => {
      const result: PlaceSearchResult = {
        name: String(r.name || String(r.display_name ?? "").split(",")[0]).slice(0, 120),
        address: String(r.display_name ?? "").slice(0, 300),
        lat: Number(r.lat),
        lng: Number(r.lon),
      };
      const a = r.address && typeof r.address === "object" ? r.address : {};
      const suburb =
        text(a.suburb) || text(a.town) || text(a.village) || text(a.city) || text(a.hamlet);
      const stateName = text(a.state);
      const postcode = text(a.postcode, 12);
      const area = text(a.city_district) || text(a.municipality) || text(a.county);
      if (suburb) result.suburb = suburb;
      if (stateName) {
        result.state = shortState(stateName);
        result.stateName = stateName;
      }
      if (postcode) result.postcode = postcode;
      if (area && area !== suburb) result.area = area;
      if (Number.isFinite(result.lat) && Number.isFinite(result.lng))
        result.distanceKm = Math.round(kmBetween({ lat, lng }, result));
      return result;
    })
    .filter(
      r =>
        r.name &&
        Number.isFinite(r.lat) &&
        Number.isFinite(r.lng) &&
        Math.abs(r.lat) <= 90 &&
        Math.abs(r.lng) <= 180
    )
    .slice(0, 6);
}
