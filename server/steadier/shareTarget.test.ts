import express from "express";
import { describe, expect, it } from "vitest";
import { registerShareTargetRoutes, SHARE_LOST_PATH } from "./shareTarget";

describe("share target fallback", () => {
  it("sends a share the phone didn't catch back with a share-again line, keeping nothing", async () => {
    const app = express();
    registerShareTargetRoutes(app);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const posted = await fetch(`http://127.0.0.1:${port}/share`, { method: "POST", body: "title=x", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "manual" });
      expect(posted.status).toBe(303);
      expect(posted.headers.get("location")).toBe(SHARE_LOST_PATH);
      const got = await fetch(`http://127.0.0.1:${port}/share`, { redirect: "manual" });
      expect(got.headers.get("location")).toBe("/");
    } finally {
      server.close();
    }
  });
});
