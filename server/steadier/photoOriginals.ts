/**
 * Originals for asset photos (owner-approved 2026-12-10).
 *
 * Asset photos keep the file as the phone took it, next to the smaller copy
 * that's shown: PHOTO_DIR/<owner>/originals/<fingerprint of the shown copy>.<ext>.
 * - Location off (the default): every GPS and location tag is removed from
 *   the original with exiftool, which rewrites only the metadata, so the
 *   picture itself is not re-compressed. It is then checked: an original that
 *   still has a location is never kept.
 * - The date taken is read from the original before anything is removed.
 * - Never served inline: only as a download for its owner.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { HASH_PATTERN } from "../../client/src/domain/photos";

export const ORIGINALS = "originals";
const EXTENSIONS: Record<string, string> = { jpeg: "jpg", heif: "heic", png: "png", webp: "webp", tiff: "tif", gif: "gif" };
export const ORIGINAL_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  heic: "image/heic",
  png: "image/png",
  webp: "image/webp",
  tif: "image/tiff",
  gif: "image/gif",
};

export type Exiftool = (args: string[]) => Promise<string>;

export const exiftool: Exiftool = args =>
  new Promise((resolve, reject) =>
    execFile("exiftool", args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout)
    )
  );

/** "2026:06:14 10:32:05" (EXIF, the camera's local time) → "2026-06-14T10:32". */
export function exifDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m || m[1] === "0000") return null;
  const [, y, mo, d, h, mi] = m;
  if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null;
  return h ? `${y}-${mo}-${d}T${h}:${mi}` : `${y}-${mo}-${d}`;
}

/** Date taken, from the first tag that has one. */
export async function readTakenAt(file: string, tool: Exiftool = exiftool): Promise<string | null> {
  try {
    const [info] = JSON.parse(await tool(["-j", "-DateTimeOriginal", "-CreateDate", "-ContentCreateDate", file])) as Record<string, unknown>[];
    return exifDate(info?.DateTimeOriginal) ?? exifDate(info?.CreateDate) ?? exifDate(info?.ContentCreateDate);
  } catch {
    return null;
  }
}

/** Tags that still say where it was taken (empty = none left). */
export async function locationTags(file: string, tool: Exiftool = exiftool): Promise<string[]> {
  const [info] = JSON.parse(await tool(["-j", "-a", "-G1", "-gps:all", "-xmp:GPS*", "-xmp:Location*", "-xmp:City", "-xmp:Country*", file])) as Record<string, unknown>[];
  return Object.keys(info ?? {}).filter(key => key !== "SourceFile");
}

/** Remove location in place, metadata only; throws if any is left. */
export async function stripLocation(file: string, tool: Exiftool = exiftool): Promise<void> {
  await tool(["-q", "-q", "-overwrite_original", "-gps:all=", "-xmp:GPS*=", "-xmp:Location*=", "-xmp:City=", "-xmp:Country*=", file]);
  const left = await locationTags(file, tool);
  if (left.length) throw new Error(`Location still in the original (${left.join(", ")}).`);
}

function ownerOriginals(dir: string, ownerId: number): string {
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0) throw new Error("Bad owner.");
  return path.join(dir, String(ownerId), ORIGINALS);
}

export async function originalExtension(input: Buffer): Promise<string> {
  const meta = await sharp(input).metadata().catch(() => null);
  return EXTENSIONS[meta?.format ?? ""] ?? "bin";
}

export interface KeptOriginal {
  kept: boolean;
  takenAt: string | null;
  bytes: number;
}

/**
 * Keep the original beside the shown copy `hash`. Never throws: an original
 * that can't be cleaned is simply not kept (the shown copy still is).
 */
export async function keepOriginal(
  dir: string,
  ownerId: number,
  hash: string,
  input: Buffer,
  keepLocation: boolean,
  tool: Exiftool = exiftool
): Promise<KeptOriginal & { error?: string }> {
  if (!HASH_PATTERN.test(hash)) throw new Error("Bad fingerprint.");
  const folder = ownerOriginals(dir, ownerId);
  await fs.mkdir(folder, { recursive: true, mode: 0o755 });
  const ext = await originalExtension(input);
  const target = path.join(folder, `${hash}.${ext}`);
  const temp = path.join(folder, `.${randomUUID()}.${ext}`);
  await fs.writeFile(temp, input, { mode: 0o644 });
  try {
    const takenAt = await readTakenAt(temp, tool);
    if (!keepLocation) await stripLocation(temp, tool);
    const existing = await fs.stat(target).catch(() => null);
    if (existing) {
      await fs.rm(temp, { force: true });
      return { kept: true, takenAt, bytes: existing.size };
    }
    await fs.rename(temp, target);
    return { kept: true, takenAt, bytes: (await fs.stat(target)).size };
  } catch (error) {
    await fs.rm(temp, { force: true });
    return { kept: false, takenAt: null, bytes: 0, error: error instanceof Error ? error.message : "unknown" };
  }
}

/** The kept original's path, if there is one. */
export async function findOriginal(dir: string, ownerId: number, hash: string): Promise<string | null> {
  if (!HASH_PATTERN.test(hash)) return null;
  const folder = ownerOriginals(dir, ownerId);
  const names = await fs.readdir(folder).catch(() => [] as string[]);
  const name = names.find(n => n.startsWith(`${hash}.`) && !n.startsWith("."));
  return name ? path.join(folder, name) : null;
}

/** Relative paths ("46/originals/<hash>.heic") removed, for purged.log. */
export async function removeOriginal(dir: string, ownerId: number, hash: string): Promise<string[]> {
  const file = await findOriginal(dir, ownerId, hash);
  if (!file) return [];
  await fs.rm(file, { force: true });
  return [path.relative(dir, file).split(path.sep).join("/")];
}
