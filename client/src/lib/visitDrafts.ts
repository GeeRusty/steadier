/**
 * Work visit drafts, kept on this phone only (2 Dec 2026).
 *
 * The draft is written after every tap, so a call, a crash or no signal
 * loses nothing; nothing reaches the workspace until Save visit. Photos taken
 * with no signal wait here (IndexedDB, a store of their own so the task photo
 * queue never touches them) and go up when the visit is saved. Everything is
 * removed on Save, Discard and sign-out.
 */
import { waitingPhotos, withUploaded, type DraftPhoto, type VisitDraft } from "../domain/work";
import type { TaskPhoto } from "../domain/photos";
import { PhotoOffline, uploadPhoto } from "./photoUpload";

const KEY = "steadier.visitDrafts.v1";

function readAll(): Record<string, VisitDraft> {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, VisitDraft> = {};
    for (const [id, d] of Object.entries(parsed as Record<string, VisitDraft>)) {
      if (d && d.v === 1 && typeof d.visitId === "string" && typeof d.placeId === "string" && typeof d.date === "string" && d.rooms && d.extras) out[id] = d;
    }
    return out;
  } catch {
    return {};
  }
}
function writeAll(all: Record<string, VisitDraft>): boolean {
  try {
    if (Object.keys(all).length) window.localStorage.setItem(KEY, JSON.stringify(all));
    else window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadDrafts(): VisitDraft[] {
  return Object.values(readAll()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
/** Keep the draft on this phone. False when the phone wouldn't store it. */
export function keepDraft(draft: VisitDraft): boolean {
  return writeAll({ ...readAll(), [draft.visitId]: draft });
}
export async function dropDraft(draft: VisitDraft): Promise<void> {
  const all = readAll();
  delete all[draft.visitId];
  writeAll(all);
  for (const p of waitingPhotos(draft)) await deleteBlob(p.id);
}
/** Sign-out: every draft and waiting photo goes. */
export async function clearAllDrafts(): Promise<void> {
  writeAll({});
  try {
    await withStore("readwrite", store => store.clear());
  } catch {
    /* nothing stored */
  }
}

// ---- Photos waiting for signal ----

const DB = "steadier-visit-photos";
const STORE = "photos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
async function putBlob(id: string, blob: Blob): Promise<boolean> {
  try {
    await withStore("readwrite", store => store.put(blob, id));
    return true;
  } catch {
    return false;
  }
}
async function getBlob(id: string): Promise<Blob | null> {
  try {
    return ((await withStore("readonly", store => store.get(id))) as Blob | undefined) ?? null;
  } catch {
    return null;
  }
}
async function deleteBlob(id: string): Promise<void> {
  try {
    await withStore("readwrite", store => store.delete(id));
  } catch {
    /* tried */
  }
}

function photoRecord(up: Awaited<ReturnType<typeof uploadPhoto>>, id: string): TaskPhoto {
  return { id, hash: up.hash, addedAt: new Date().toISOString(), label: null, width: up.width, height: up.height, bytes: up.bytes, markup: [] };
}

/**
 * Take a photo for the draft: uploaded straight away when there's signal,
 * otherwise kept on the phone to go up with the visit. Location is always
 * removed (visit photos are at clients' homes).
 */
export async function takeDraftPhoto(file: Blob): Promise<{ photo: DraftPhoto } | { error: string }> {
  const id = `photo-v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  try {
    const up = await uploadPhoto(file, false);
    return { photo: { id, photo: photoRecord(up, id) } };
  } catch (error) {
    if (!(error instanceof PhotoOffline)) return { error: error instanceof Error ? error.message : "The photo couldn't be saved." };
    return (await putBlob(id, file)) ? { photo: { id, waiting: true } } : { error: "No signal, and the phone wouldn't keep the photo. Try again." };
  }
}

/** Upload the draft's waiting photos. `offline` when there's still no signal. */
export async function uploadWaiting(draft: VisitDraft): Promise<{ draft: VisitDraft; offline: boolean; lost: number }> {
  const done = new Map<string, TaskPhoto>();
  let offline = false;
  let lost = 0;
  for (const p of waitingPhotos(draft)) {
    const blob = await getBlob(p.id);
    if (!blob) {
      lost++;
      continue;
    }
    try {
      done.set(p.id, photoRecord(await uploadPhoto(blob, false), p.id));
      await deleteBlob(p.id);
    } catch (error) {
      if (error instanceof PhotoOffline) {
        offline = true;
        break;
      }
      lost++;
    }
  }
  let next = withUploaded(draft, done);
  // A photo the phone lost can't be sent; drop it so the visit can still be saved.
  if (lost && !offline) {
    const keep = (list: DraftPhoto[] | undefined) => list?.filter(p => p.photo);
    next = {
      ...next,
      photos: keep(next.photos)!,
      problems: next.problems.map(pr => ({ ...pr, photos: keep(pr.photos)! })),
      rooms: Object.fromEntries(Object.entries(next.rooms).map(([k, r]) => [k, { ...r, ...(r.photos ? { photos: keep(r.photos) } : {}) }])) as VisitDraft["rooms"],
      extras: Object.fromEntries(Object.entries(next.extras).map(([k, x]) => [k, { ...x, ...(x.photos ? { photos: keep(x.photos) } : {}) }])) as VisitDraft["extras"],
    };
  }
  return { draft: next, offline, lost };
}

/** A waiting photo's preview URL (revoke when done), or null. */
export async function waitingPreview(id: string): Promise<string | null> {
  const blob = await getBlob(id);
  return blob ? URL.createObjectURL(blob) : null;
}
