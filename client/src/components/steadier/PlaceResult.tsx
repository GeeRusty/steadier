import React from "react";
/** One address-search result, shown the same in Near me and the task editor. */
export interface PlaceSearchResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
  suburb?: string;
  /** "SA", "VIC" … (full name outside Australia). */
  state?: string;
  stateName?: string;
  postcode?: string;
  /** Council or district, e.g. "City of Holdfast Bay". */
  area?: string;
  distanceKm?: number;
}

/** "Kingston Park, SA 5049" — for "Will save … at …". Falls back to the name. */
export function placeResultWhere(r: PlaceSearchResult): string {
  if (!r.suburb) return r.name;
  const tail = [r.state, r.postcode].filter(Boolean).join(" ");
  return tail ? `${r.suburb}, ${tail}` : r.suburb;
}

function firstLine(r: PlaceSearchResult): string {
  if (!r.suburb) return r.name;
  const tail = [r.state, r.postcode].filter(Boolean).join(" ");
  const where = tail ? `${r.suburb} · ${tail}` : r.suburb;
  const business = r.name && r.name.toLowerCase() !== r.suburb.toLowerCase() ? r.name : "";
  return business ? `${business} — ${where}` : where;
}

function secondLine(r: PlaceSearchResult): string {
  const region = [r.area, r.stateName ?? r.state].filter(Boolean).join(", ");
  const away = r.distanceKm !== undefined ? `${r.distanceKm} km away` : "";
  const line = [region, away].filter(Boolean).join(" · ");
  return line || r.address;
}

export default function PlaceResult({
  result,
  active,
  onChoose,
}: {
  result: PlaceSearchResult;
  active: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      className={active ? "place-result active" : "place-result"}
      aria-pressed={active}
      title={result.address}
      onClick={onChoose}
    >
      <strong>{firstLine(result)}</strong>
      <span className="small muted">{secondLine(result)}</span>
    </button>
  );
}
