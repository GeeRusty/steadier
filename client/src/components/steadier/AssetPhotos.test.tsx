import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addLogEntry, newAsset } from "../../domain/assets";
import type { TaskPhoto } from "../../domain/photos";
import type { AssetLogEntry, Workspace } from "../../domain/types";
import { AssetPhotosPanel, EntryPhotoField, PhotoStrip } from "./AssetPhotos";

const AT = "2026-12-10T10:00:00+10:30";
const photo = (id: string, c: string, extra: Partial<TaskPhoto> = {}): TaskPhoto => ({
  id,
  hash: c.repeat(64),
  addedAt: AT,
  label: null,
  width: 800,
  height: 600,
  bytes: 1000,
  markup: [],
  ...extra,
});
const entry = (id: string, kind: AssetLogEntry["kind"], date: string, photos: TaskPhoto[]): AssetLogEntry => ({
  id, kind, date, reading: null, cost: null, by: "", notes: "", conditionAfter: null, planId: null, taskId: null, createdAt: AT, updatedAt: AT, photos,
});

function ute() {
  let w = { tasks: [], projects: [], assets: [newAsset("ute", "Ute", "vehicle", AT, { meter: "km" })] } as unknown as Workspace;
  w = addLogEntry(w, "ute", entry("e1", "wear", "2026-01-20", [photo("p1", "a", { takenAt: "2026-01-18", caption: "Front left tyre" })]));
  w = addLogEntry(w, "ute", entry("e2", "damage", "2026-06-20", [photo("p2", "b")]));
  return w.assets![0];
}
const noop = () => {};

describe("asset photos on screen", () => {
  it("the Photos view lists photos newest first, filters by type and offers Compare, in plain words", () => {
    const html = renderToStaticMarkup(<AssetPhotosPanel asset={ute()} readOnly={false} change={() => true} onClose={noop} />);
    expect(html).toContain("Photos (2)");
    expect(html).toContain("Compare");
    expect(html.indexOf("Damage")).toBeLessThan(html.indexOf("Wear"));
    expect(html).toContain(">All<");
    expect(html).toContain("taken 18 Jan 2026");
    expect(html).not.toMatch(/color:\s*(red|green|#[0-9a-f]{3,6})/i);
  });

  it("each form photo has a caption and the day taken, with camera and gallery", () => {
    const html = renderToStaticMarkup(<EntryPhotoField photos={[photo("p1", "a", { takenAt: "2026-01-18T09:30", caption: "Tread" })]} onChange={noop} keepLocation={false} />);
    expect(html).toContain("Caption (optional)");
    expect(html).toContain('value="2026-01-18"');
    expect(html).toContain("+ Photo");
    expect(html).toContain("From gallery");
    expect(html).toContain("Remove");
  });

  it("stops at 10 photos an entry", () => {
    const ten = Array.from({ length: 10 }, (_, i) => photo(`p${i}`, "c"));
    const html = renderToStaticMarkup(<EntryPhotoField photos={ten} onChange={noop} keepLocation={false} />);
    expect(html).toContain("10 is the most for one entry.");
  });

  it("History strip: one button per photo, nothing when there are none", () => {
    expect(renderToStaticMarkup(<PhotoStrip photos={[photo("p1", "a"), photo("p2", "b")]} onOpen={noop} />).match(/<button/g)).toHaveLength(2);
    expect(renderToStaticMarkup(<PhotoStrip photos={[]} onOpen={noop} />)).toBe("");
  });
});
