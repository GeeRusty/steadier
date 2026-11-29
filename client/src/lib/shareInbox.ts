/** The photo a share left in the share inbox (see public/sw.js). */
const SHARE_CACHE = "share-inbox-v1";
const SHARE_PHOTO = "/share-inbox/photo";
/** Older than this, a waiting photo is stale and dropped. */
const KEEP_MS = 30 * 60_000;

export async function takeSharedPhoto(): Promise<File | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const hit = await cache.match(SHARE_PHOTO);
    if (!hit) return null;
    const at = Number(hit.headers.get("X-Shared-At") || 0);
    const blob = await hit.blob();
    if (!blob.size || (at && Date.now() - at > KEEP_MS)) {
      await cache.delete(SHARE_PHOTO);
      return null;
    }
    const type = blob.type || hit.headers.get("Content-Type") || "image/jpeg";
    const ext = type.includes("png") ? "png" : type.includes("heic") ? "heic" : type.includes("webp") ? "webp" : "jpg";
    return new File([blob], `shared.${ext}`, { type });
  } catch {
    return null;
  }
}

/** Let go of the shared photo once it's used or the share is cancelled. */
export async function clearSharedPhoto(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    await (await caches.open(SHARE_CACHE)).delete(SHARE_PHOTO);
  } catch {
    // Nothing to clear.
  }
}
