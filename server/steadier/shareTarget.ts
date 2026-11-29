/**
 * Android's share sheet posts to /share. The phone's offline layer
 * (public/sw.js) normally catches it; when that isn't running yet (the
 * first open after installing), the share would otherwise vanish, so the
 * server sends you back with a plain "share it again" line. The server
 * never reads or keeps what was shared.
 */
import type { Express } from "express";

export const SHARE_LOST_PATH = "/?share=1&shared=lost";

export function registerShareTargetRoutes(app: Express): void {
  app.post("/share", (_req, res) => {
    res.set("Cache-Control", "no-store").redirect(303, SHARE_LOST_PATH);
  });
  app.get("/share", (_req, res) => {
    res.set("Cache-Control", "no-store").redirect(303, "/");
  });
}
