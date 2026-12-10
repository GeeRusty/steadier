import { describe, expect, it } from "vitest";
import {
  apartText,
  assetPhotos,
  comparePair,
  photoFromUpload,
  photoKindLabel,
  photoKinds,
  removeEntryPhoto,
  setEntryPhotoDetails,
  withDetails,
} from "./assetPhotos";
import { addLogEntry, addReading, assetsForConnector, editLogEntry, LOG_KIND_LABEL, LOG_KINDS, MAX_LOG_PHOTOS, newAsset, validateAssets } from "./assets";
import { photoHashes, type TaskPhoto } from "./photos";
import type { Asset, AssetLogEntry, Workspace } from "./types";

const AT = "2026-12-10T10:00:00+10:30";
const hash = (c: string) => c.repeat(64);
const photo = (id: string, h: string, extra: Partial<TaskPhoto> = {}): TaskPhoto => ({
  id,
  hash: hash(h),
  addedAt: "2026-12-10T09:00:00+10:30",
  label: null,
  width: 800,
  height: 600,
  bytes: 1000,
  markup: [],
  ...extra,
});
const entry = (id: string, kind: AssetLogEntry["kind"], date: string, photos?: TaskPhoto[]): AssetLogEntry => ({
  id,
  kind,
  date,
  reading: null,
  cost: null,
  by: "",
  notes: "",
  conditionAfter: null,
  planId: null,
  taskId: null,
  createdAt: AT,
  updatedAt: AT,
  ...(photos ? { photos } : {}),
});

function ute(): Workspace {
  const asset = newAsset("asset-ute", "Ute", "vehicle", AT, { meter: "km" });
  let w = { tasks: [], projects: [], assets: [asset] } as unknown as Workspace;
  w = addLogEntry(w, asset.id, entry("e-jan", "wear", "2026-01-20", [photo("p-jan", "a", { takenAt: "2026-01-18", caption: "Front left tyre" })]));
  w = addLogEntry(w, asset.id, entry("e-jun", "wear", "2026-06-20", [photo("p-jun", "b", { takenAt: "2026-06-19T08:05" })]));
  w = addLogEntry(w, asset.id, entry("e-dmg", "damage", "2026-03-02", [photo("p-dmg", "c")]));
  w = addReading(w, asset.id, { id: "r-1", date: "2026-07-01", value: 120000, createdAt: AT, photos: [photo("p-odo", "d", { takenAt: "2026-07-01" })] });
  return w;
}
const assetOf = (w: Workspace): Asset => w.assets![0];

describe("asset photo kinds", () => {
  it("adds Damage, Wear and Receipt, and shows Inspection as Check", () => {
    expect(LOG_KINDS).toEqual(["service", "repair", "inspection", "damage", "wear", "receipt", "note"]);
    expect(LOG_KIND_LABEL.inspection).toBe("Check");
    expect(photoKindLabel("reading")).toBe("Reading");
    expect(photoKindLabel("receipt")).toBe("Receipt");
  });
});

describe("the asset's photos", () => {
  it("lists every photo newest first by the day it was taken, readings included", () => {
    const items = assetPhotos(assetOf(ute()));
    expect(items.map(i => i.photo.id)).toEqual(["p-odo", "p-jun", "p-dmg", "p-jan"]);
    expect(items.find(i => i.photo.id === "p-dmg")!.day).toBe("2026-03-02"); // no date taken: the entry's date
    expect(photoKinds(items)).toEqual(["damage", "wear", "reading"]);
  });

  it("compares older on the left and says how far apart", () => {
    const items = assetPhotos(assetOf(ute()));
    const jun = items.find(i => i.photo.id === "p-jun")!;
    const jan = items.find(i => i.photo.id === "p-jan")!;
    expect(comparePair(jun, jan).map(i => i.photo.id)).toEqual(["p-jan", "p-jun"]);
    expect(apartText(jan.day, jun.day)).toBe("5 months apart");
    expect(apartText("2026-01-01", "2026-01-13")).toBe("12 days apart");
    expect(apartText("2026-01-01", "2026-01-01")).toBe("Same day");
  });

  it("edits caption and date taken, and refuses a bad date", () => {
    const w = setEntryPhotoDetails(ute(), "asset-ute", "log", "e-dmg", "p-dmg", { caption: "  Dent,  rear door ", takenAt: "2026-03-01" }, AT);
    const p = assetOf(w).logs.find(l => l.id === "e-dmg")!.photos![0];
    expect(p).toMatchObject({ caption: "Dent, rear door", takenAt: "2026-03-01" });
    const same = setEntryPhotoDetails(w, "asset-ute", "log", "e-dmg", "p-dmg", { takenAt: "1 March" }, AT);
    expect(same).toBe(w);
    const cleared = withDetails(p, { caption: "", takenAt: null })!;
    expect(cleared.caption).toBeUndefined();
    expect(cleared.takenAt).toBeUndefined();
  });

  it("removes one photo from a reading, and the entry loses its photo list when empty", () => {
    const w = removeEntryPhoto(ute(), "asset-ute", "reading", "r-1", "p-odo", AT);
    expect(assetOf(w).readings[0].photos).toBeUndefined();
    expect(assetPhotos(assetOf(w)).map(i => i.photo.id)).not.toContain("p-odo");
  });

  it("keeps to 10 photos an entry", () => {
    const many = Array.from({ length: MAX_LOG_PHOTOS + 1 }, (_, i) => photo(`m${i}`, "e"));
    const w = ute();
    expect(editLogEntry(w, "asset-ute", "e-dmg", { photos: many }, AT)).toBe(w);
    expect(addReading(w, "asset-ute", { id: "r-2", date: "2026-08-01", value: 1, createdAt: AT, photos: many })).toBe(w);
  });

  it("a new photo carries the date read from the original", () => {
    expect(photoFromUpload({ hash: hash("f"), width: 1, height: 1, bytes: 1, takenAt: "2026-06-14T10:32" }, AT).takenAt).toBe("2026-06-14T10:32");
    expect(photoFromUpload({ hash: hash("f"), width: 1, height: 1, bytes: 1, takenAt: "not a date" }, AT).takenAt).toBeUndefined();
  });
});

describe("storage, loading and the connector", () => {
  it("counts reading photos as in use, so the purge keeps them", () => {
    expect(photoHashes(ute()).has(hash("d"))).toBe(true);
  });

  it("loads entries with the new kinds, captions, dates taken and reading photos", () => {
    const saved = JSON.parse(JSON.stringify(ute().assets));
    const loaded = validateAssets(saved);
    expect(loaded[0].readings[0].photos![0].takenAt).toBe("2026-07-01");
    expect(loaded[0].logs.find(l => l.id === "e-jan")!.photos![0].caption).toBe("Front left tyre");
    const bad = JSON.parse(JSON.stringify(saved));
    bad[0].logs[0].photos[0].takenAt = "yesterday";
    expect(() => validateAssets(bad)).toThrow(/date taken/);
  });

  it("tells Claude only how many photos an entry has, never the photos", () => {
    const summary = assetsForConnector(ute(), "2026-12-10");
    const text = JSON.stringify(summary);
    expect(text).not.toContain(hash("a"));
    expect(text).not.toContain("Front left tyre");
    const recent = summary.assets[0].recentEntries;
    expect(recent.find(e => e.date === "2026-06-20")).toEqual({ type: "wear", date: "2026-06-20", photos: 1 });
  });
});

describe("rolling back to before asset photos", () => {
  it("folds the new kinds, captions, dates and reading photos into what the older version reads, keeping the words", async () => {
    const { downgradeAssetPhotos } = await import("./assetPhotos");
    const { workspace: w, changed } = downgradeAssetPhotos(ute(), AT);
    expect(changed).toBeGreaterThan(0);
    const a = assetOf(w);
    const old = new Set(["service", "repair", "inspection", "note", "visit"]);
    expect(a.logs.every(l => old.has(l.kind))).toBe(true);
    expect(a.readings.every(r => !("photos" in r))).toBe(true);
    const jan = a.logs.find(l => l.id === "e-jan")!;
    expect(jan.notes).toContain("Wear:");
    expect(jan.notes).toContain("Photo taken 2026-01-18: Front left tyre");
    expect(jan.photos!.every(p => !("caption" in p) && !("takenAt" in p))).toBe(true);
    const moved = a.logs.find(l => l.id === "asset-log-r-1")!;
    expect(moved).toMatchObject({ kind: "note", reading: 120000, date: "2026-07-01" });
    expect(moved.photos![0].hash).toBe(hash("d"));
    expect(photoHashes(w)).toEqual(photoHashes(ute()));
  });
});
