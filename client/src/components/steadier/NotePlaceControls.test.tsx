import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotePlaceControls, { NotePlaceMarker, notePlaceFields, notePlaceLabel } from "./NotePlaceControls";
import type { Place } from "../../domain/types";

const places: Place[] = [
  { id: "place-b", name: "Bunnings", address: "", lat: -34.93, lng: 138.57, radius: 150 },
];

describe("note place controls", () => {
  it("is folded with No place, and shows nothing without saved places", () => {
    const html = renderToStaticMarkup(<NotePlaceControls value={{}} places={places} onChange={() => {}} />);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("No place");
    expect(html).toContain(">Bunnings</option>");
    expect(html).not.toContain("When I arrive");
    expect(renderToStaticMarkup(<NotePlaceControls value={{}} places={[]} onChange={() => {}} />)).toBe("");
  });

  it("with a place: arrive and Once are the defaults, with one help line", () => {
    const html = renderToStaticMarkup(
      <NotePlaceControls value={{ placeId: "place-b" }} places={places} onChange={() => {}} />
    );
    expect(html).toContain("<details");
    expect(html).toMatch(/class="on" aria-pressed="true"[^>]*>When I arrive/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>As I leave/);
    expect(html).toMatch(/class="on" aria-pressed="true"[^>]*>Once/);
    expect(html).toContain("Once: rings at the next visit, then stays quiet.");
  });

  it("every visit, leaving: label, marker and no help line", () => {
    const value = { placeId: "place-b", placeWhen: "leave" as const, placeRepeat: "every" as const };
    const html = renderToStaticMarkup(<NotePlaceControls value={value} places={places} onChange={() => {}} />);
    expect(html).toMatch(/class="on" aria-pressed="true"[^>]*>Every visit/);
    expect(html).not.toContain("Once: rings");
    expect(notePlaceLabel(value, places)).toBe("Bunnings · as I leave · every visit");
    expect(renderToStaticMarkup(<NotePlaceMarker note={value} places={places} />)).toContain(
      "Bunnings · as I leave · every visit"
    );
    // A place that is gone shows no marker; when and repeat need a place.
    expect(renderToStaticMarkup(<NotePlaceMarker note={{ placeId: "gone" }} places={places} />)).toBe("");
    expect(notePlaceFields({ placeWhen: "both" })).toEqual({});
  });
});
