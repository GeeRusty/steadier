/**
 * Photo evidence on assets (owner-approved 2026-12-10).
 *
 * Photos sit on the entry they prove: a log entry (service, repair, check,
 * damage, wear, receipt, note, visit) or a meter reading. This module reads
 * them back as one list per asset, newest first, and makes the small edits
 * the viewer offers (caption, date taken, remove). Files live on the server;
 * the workspace only holds references.
 */
import { LOG_KIND_LABEL, MAX_LOG_PHOTOS } from "./assets";
import { MAX_PHOTO_CAPTION, newPhotoId, TAKEN_AT_PATTERN, type TaskPhoto } from "./photos";
import type { Asset, AssetLogKind, Workspace } from "./types";

export type PhotoSource = "log" | "reading";
export type AssetPhotoKind = AssetLogKind | "reading";

export interface AssetPhotoItem {
  photo: TaskPhoto;
  source: PhotoSource;
  entryId: string;
  kind: AssetPhotoKind;
  /** The entry's own date (the day it was logged). */
  entryDate: string;
  /** The day the photo shows under: when taken, else the entry's own date. */
  day: string;
}

export function photoKindLabel(kind: AssetPhotoKind): string {
  return kind === "reading" ? "Reading" : LOG_KIND_LABEL[kind];
}

/** Every photo on an asset, newest first (by day taken, then when added). */
export function assetPhotos(asset: Asset): AssetPhotoItem[] {
  const items: AssetPhotoItem[] = [];
  for (const log of asset.logs)
    for (const photo of log.photos ?? [])
      items.push({ photo, source: "log", entryId: log.id, kind: log.kind, entryDate: log.date, day: photo.takenAt?.slice(0, 10) ?? log.date });
  for (const reading of asset.readings ?? [])
    for (const photo of reading.photos ?? [])
      items.push({ photo, source: "reading", entryId: reading.id, kind: "reading", entryDate: reading.date, day: photo.takenAt?.slice(0, 10) ?? reading.date });
  return items.sort((a, b) => b.day.localeCompare(a.day) || b.photo.addedAt.localeCompare(a.photo.addedAt));
}

const KIND_ORDER: AssetPhotoKind[] = ["service", "repair", "inspection", "damage", "wear", "receipt", "reading", "note", "visit"];

/** The kinds that have photos, in a fixed order (for the filter). */
export function photoKinds(items: AssetPhotoItem[]): AssetPhotoKind[] {
  const present = new Set(items.map(i => i.kind));
  return KIND_ORDER.filter(k => present.has(k));
}

/** Two photos side by side: the older on the left. */
export function comparePair(a: AssetPhotoItem, b: AssetPhotoItem): [AssetPhotoItem, AssetPhotoItem] {
  return a.day < b.day || (a.day === b.day && a.photo.addedAt <= b.photo.addedAt) ? [a, b] : [b, a];
}

/** "4 months apart", "12 days apart", "Same day". */
export function apartText(older: string, newer: string): string {
  const days = Math.round((Date.parse(newer) - Date.parse(older)) / 86_400_000);
  if (!Number.isFinite(days) || days <= 0) return "Same day";
  if (days < 60) return `${days} day${days === 1 ? "" : "s"} apart`;
  const months = Math.round(days / 30.4);
  if (months < 24) return `${months} months apart`;
  return `${Math.round(days / 365)} years apart`;
}

export interface UploadedRef {
  hash: string;
  width: number;
  height: number;
  bytes: number;
  takenAt?: string | null;
}

/** A new photo reference from an upload. */
export function photoFromUpload(up: UploadedRef, addedAt: string): TaskPhoto {
  const photo: TaskPhoto = { id: newPhotoId(), hash: up.hash, addedAt, label: null, width: up.width, height: up.height, bytes: up.bytes, markup: [] };
  if (up.takenAt && TAKEN_AT_PATTERN.test(up.takenAt)) photo.takenAt = up.takenAt;
  return photo;
}

export interface PhotoDetails {
  caption?: string;
  /** null clears it (falls back to when it was added). */
  takenAt?: string | null;
}

/** Apply caption / date taken; returns null when the details aren't valid. */
export function withDetails(photo: TaskPhoto, details: PhotoDetails): TaskPhoto | null {
  const next: TaskPhoto = { ...photo };
  if (details.caption !== undefined) {
    const caption = details.caption.replace(/\s+/g, " ").trim();
    if (caption.length > MAX_PHOTO_CAPTION) return null;
    if (caption) next.caption = caption;
    else delete next.caption;
  }
  if (details.takenAt !== undefined) {
    if (details.takenAt === null || details.takenAt === "") delete next.takenAt;
    else if (TAKEN_AT_PATTERN.test(details.takenAt) && Number.isFinite(Date.parse(details.takenAt.slice(0, 10)))) next.takenAt = details.takenAt;
    else return null;
  }
  return next;
}

function mapEntryPhotos(
  workspace: Workspace,
  assetId: string,
  source: PhotoSource,
  entryId: string,
  at: string,
  change: (photos: TaskPhoto[]) => TaskPhoto[] | null
): Workspace {
  let changed = false;
  const assets = (workspace.assets ?? []).map(asset => {
    if (asset.id !== assetId) return asset;
    const apply = <T extends { id: string; photos?: TaskPhoto[] }>(entry: T, stamp: (e: T) => T): T => {
      if (entry.id !== entryId) return entry;
      const next = change(entry.photos ?? []);
      if (!next || next.length > MAX_LOG_PHOTOS) return entry;
      changed = true;
      const copy = stamp({ ...entry });
      if (next.length) copy.photos = next;
      else delete copy.photos;
      return copy;
    };
    if (source === "log") {
      const logs = asset.logs.map(l => apply(l, e => ({ ...e, updatedAt: at })));
      return changed ? { ...asset, logs, updatedAt: at } : asset;
    }
    const readings = (asset.readings ?? []).map(r => apply(r, e => e));
    return changed ? { ...asset, readings, updatedAt: at } : asset;
  });
  return changed ? { ...workspace, assets } : workspace;
}

export function setEntryPhotoDetails(
  workspace: Workspace,
  assetId: string,
  source: PhotoSource,
  entryId: string,
  photoId: string,
  details: PhotoDetails,
  at: string
): Workspace {
  return mapEntryPhotos(workspace, assetId, source, entryId, at, photos => {
    const target = photos.find(p => p.id === photoId);
    const next = target && withDetails(target, details);
    return next ? photos.map(p => (p.id === photoId ? next : p)) : null;
  });
}

/** Remove one photo; its file is kept 30 days (the usual purge rule). */
export function removeEntryPhoto(workspace: Workspace, assetId: string, source: PhotoSource, entryId: string, photoId: string, at: string): Workspace {
  return mapEntryPhotos(workspace, assetId, source, entryId, at, photos =>
    photos.some(p => p.id === photoId) ? photos.filter(p => p.id !== photoId) : null
  );
}

/** Replace an entry's photos (the entry and reading forms save the whole list). */
export function setEntryPhotos(workspace: Workspace, assetId: string, source: PhotoSource, entryId: string, photos: TaskPhoto[], at: string): Workspace {
  return mapEntryPhotos(workspace, assetId, source, entryId, at, () => photos);
}

/**
 * Only for rolling back to a version before asset photos (scripts/rollback.sh
 * notes): Damage, Wear and Receipt entries become Notes starting "Damage: ";
 * captions and dates taken go into the entry's notes; reading photos move to
 * a Note entry on the same day. Nothing is lost that the older version can hold.
 */
export function downgradeAssetPhotos(workspace: Workspace, at: string): { workspace: Workspace; changed: number } {
  let changed = 0;
  const assets = (workspace.assets ?? []).map(asset => {
    let touched = false;
    const extra: string[] = [];
    const logs = asset.logs.map(log => {
      let next = log;
      const lines: string[] = [];
      if (log.kind === "damage" || log.kind === "wear" || log.kind === "receipt") {
        lines.push(`${LOG_KIND_LABEL[log.kind]}:`);
        next = { ...next, kind: "note" };
      }
      if (log.photos?.some(p => p.caption || p.takenAt)) {
        for (const p of log.photos) if (p.caption || p.takenAt) lines.push(`Photo${p.takenAt ? ` taken ${p.takenAt}` : ""}${p.caption ? `: ${p.caption}` : ""}`);
        next = { ...next, photos: log.photos.map(({ caption: _c, takenAt: _t, ...rest }) => rest) };
      }
      if (next === log) return log;
      touched = true;
      changed++;
      const head = lines[0]?.endsWith(":") ? `${lines.shift()} ` : "";
      return { ...next, notes: [`${head}${log.notes}`.trim(), ...lines].filter(Boolean).join("\n").slice(0, 2000), updatedAt: at };
    });
    const readings = (asset.readings ?? []).map(r => {
      if (!r.photos) return r;
      touched = true;
      changed++;
      extra.push(r.id);
      const { photos: _p, ...rest } = r;
      return rest;
    });
    const moved = (asset.readings ?? [])
      .filter(r => r.photos?.length)
      .map(r => ({
        id: `asset-log-${r.id}`,
        kind: "note" as const,
        date: r.date,
        reading: r.value,
        cost: null,
        by: "",
        notes: "Photo of the meter reading",
        conditionAfter: null,
        planId: null,
        taskId: null,
        createdAt: r.createdAt,
        updatedAt: at,
        photos: r.photos!.map(({ caption: _c, takenAt: _t, ...rest }) => rest),
      }));
    return touched ? { ...asset, logs: [...logs, ...moved], readings, updatedAt: at } : asset;
  });
  return changed ? { workspace: { ...workspace, assets }, changed } : { workspace, changed: 0 };
}
