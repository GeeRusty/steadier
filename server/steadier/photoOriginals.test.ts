import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Workspace } from "../../client/src/domain/types";
import { exifDate, exiftool, findOriginal, keepOriginal, locationTags, readTakenAt, type Exiftool } from "./photoOriginals";
import { processPhoto, purgePhotos, registerPhotoRoutes, storePhoto } from "./photos";

const HAS_EXIFTOOL = (() => {
  try {
    execFileSync("exiftool", ["-ver"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

async function photoWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 120, g: 170, b: 210 } } })
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { Make: "TestCam" },
      IFD2: { DateTimeOriginal: "2026:06:14 10:32:05" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "34/1 55/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "138/1 36/1 0/1" },
    })
    .toBuffer();
}

/** Stands in for exiftool: remembers which files were cleaned. */
function fakeExiftool(options: { failStrip?: boolean } = {}) {
  const cleaned = new Set<string>();
  const calls: string[][] = [];
  const tool: Exiftool = async args => {
    calls.push(args);
    const file = args[args.length - 1];
    if (args.includes("-overwrite_original")) {
      if (!options.failStrip) cleaned.add(path.basename(file));
      return "";
    }
    if (args.includes("-DateTimeOriginal")) return JSON.stringify([{ SourceFile: file, DateTimeOriginal: "2026:06:14 10:32:05" }]);
    const gone = [...cleaned].some(name => path.basename(file) === name);
    return JSON.stringify([gone ? { SourceFile: file } : { SourceFile: file, "GPS:GPSLatitude": "34 deg" }]);
  };
  return { tool, calls };
}

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "originals-test-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});
const HASH = "a".repeat(64);

describe("date taken", () => {
  it("reads the camera's date and time, and ignores empty ones", () => {
    expect(exifDate("2026:06:14 10:32:05")).toBe("2026-06-14T10:32");
    expect(exifDate("2026:06:14")).toBe("2026-06-14");
    expect(exifDate("0000:00:00 00:00:00")).toBeNull();
    expect(exifDate("2026:13:01 10:00:00")).toBeNull();
    expect(exifDate(undefined)).toBeNull();
  });
});

describe("keeping the original", () => {
  it("removes location before keeping it, and reads the date taken first", async () => {
    const { tool, calls } = fakeExiftool();
    const kept = await keepOriginal(dir, 7, HASH, await photoWithGps(), false, tool);
    expect(kept).toMatchObject({ kept: true, takenAt: "2026-06-14T10:32" });
    const file = await findOriginal(dir, 7, HASH);
    expect(file && path.basename(file)).toBe(`${HASH}.jpg`);
    const order = calls.map(a => (a.includes("-overwrite_original") ? "strip" : a.includes("-DateTimeOriginal") ? "date" : "check"));
    expect(order).toEqual(["date", "strip", "check"]);
  });

  it("leaves location in when the owner keeps it", async () => {
    const { tool, calls } = fakeExiftool();
    expect((await keepOriginal(dir, 7, HASH, await photoWithGps(), true, tool)).kept).toBe(true);
    expect(calls.some(a => a.includes("-overwrite_original"))).toBe(false);
  });

  it("never keeps an original that still has a location", async () => {
    const { tool } = fakeExiftool({ failStrip: true });
    const kept = await keepOriginal(dir, 7, HASH, await photoWithGps(), false, tool);
    expect(kept.kept).toBe(false);
    expect(await findOriginal(dir, 7, HASH)).toBeNull();
    expect(await fs.readdir(path.join(dir, "7", "originals"))).toEqual([]);
  });

  it.skipIf(!HAS_EXIFTOOL)("with the real exiftool (server image): location gone, picture untouched, date kept", async () => {
    const input = await photoWithGps();
    const source = path.join(dir, "in.jpg");
    await fs.writeFile(source, input);
    expect((await locationTags(source, exiftool)).length).toBeGreaterThan(0);
    const kept = await keepOriginal(dir, 7, HASH, input, false);
    expect(kept).toMatchObject({ kept: true, takenAt: "2026-06-14T10:32" });
    const file = (await findOriginal(dir, 7, HASH))!;
    expect(await locationTags(file, exiftool)).toEqual([]);
    expect(await readTakenAt(file)).toBe("2026-06-14T10:32");
    const pixels = (b: Buffer | string) => sharp(b).raw().toBuffer();
    expect((await pixels(file)).equals(await pixels(input))).toBe(true);
  });
});

describe("originals: purge, upload and download", () => {
  it("the 30-day purge removes the original too, and lists it for the backup", async () => {
    const shown = await processPhoto(await photoWithGps(), false);
    const hash = await storePhoto(dir, 7, shown);
    await keepOriginal(dir, 7, hash, await photoWithGps(), false, fakeExiftool().tool);
    const empty = { tasks: [], assets: [] } as unknown as Workspace;
    const source = { current: async () => empty, kept: async () => [] };
    await purgePhotos(dir, source, new Date("2026-12-01T00:00:00Z"));
    expect(await findOriginal(dir, 7, hash)).not.toBeNull();
    await purgePhotos(dir, source, new Date("2027-01-05T00:00:00Z"));
    expect(await findOriginal(dir, 7, hash)).toBeNull();
    const log = await fs.readFile(path.join(dir, "purged.log"), "utf8");
    expect(log).toContain(`7/${hash}.jpg`);
    expect(log).toContain(`7/originals/${hash}.jpg`);
  });

  it("asset upload keeps the original and gives the date taken; download is the owner's only", async () => {
    const app = express();
    let user = 7;
    registerPhotoRoutes(app, { dir, userId: async () => user, currentHashes: async () => new Set(), exiftool: fakeExiftool().tool });
    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const up = await fetch(`${base}/api/steadier/photos?original=keep`, {
        method: "POST",
        body: await photoWithGps(),
        headers: { "X-Steadier-Request": "1", "X-Steadier-Owner": "7", "Content-Type": "image/jpeg" },
      });
      expect(up.status).toBe(201);
      const info = (await up.json()) as { hash: string; originalKept: boolean; takenAt: string; locationRemoved: boolean };
      expect(info).toMatchObject({ originalKept: true, takenAt: "2026-06-14T10:32", locationRemoved: true });
      const got = await fetch(`${base}/api/steadier/photos/${info.hash}/original`);
      expect(got.status).toBe(200);
      expect(got.headers.get("content-disposition")).toContain("attachment");
      expect(got.headers.get("content-type")).toBe("image/jpeg");
      user = 8;
      expect((await fetch(`${base}/api/steadier/photos/${info.hash}/original`)).status).toBe(404);
      // A task photo (no original=keep) keeps no original.
      user = 7;
      const plain = await fetch(`${base}/api/steadier/photos`, {
        method: "POST",
        body: await sharp({ create: { width: 50, height: 50, channels: 3, background: "#888" } }).jpeg().toBuffer(),
        headers: { "X-Steadier-Request": "1", "X-Steadier-Owner": "7", "Content-Type": "image/jpeg" },
      });
      const plainInfo = (await plain.json()) as { hash: string; originalKept?: boolean };
      expect(plainInfo.originalKept).toBeUndefined();
      expect((await fetch(`${base}/api/steadier/photos/${plainInfo.hash}/original`)).status).toBe(404);
    } finally {
      server.close();
    }
  }, 30_000);
});
