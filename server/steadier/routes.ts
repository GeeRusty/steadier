import type { Express, Request, Response } from "express";
import type { CloudRecord } from "../../shared/cloud";
import { COMPASS_READ_SCOPE, COMPASS_READ_WRITE_SCOPE, WIDGET_SCOPE, isWidgetScope } from "../../shared/compassConnection";
import { attentionCounts, attentionTotal } from "../../client/src/domain/attentionCount";
import { actNowCount, tidyUpCount } from "../../client/src/domain/todayTop";
import { reviewStatus } from "../../client/src/domain/review";
import { readWeather, roundPoint, type WeatherReader } from "./weather";
import { widgetSnapshot } from "../../client/src/domain/widget";
import { applyPhoneSync, blocksSnapshot, parsePhoneSync, type PhoneSync } from "../../client/src/domain/blocks";
import { placesSnapshot } from "../../client/src/domain/places";
import { notificationSettings, placeRemindersOn } from "../../client/src/domain/notifications";
import { adelaideClock } from "../../client/src/domain/time";
import { sdk } from "../_core/sdk";
import { parseNear, searchPlaces } from "./placeSearch";
import { compassContext, workspaceSheetCsv } from "./projections";
import { createProductionRepository } from "./repository";
import {
  BACKUP_LIMIT,
  ChangeError,
  applyGuardedChange,
  type WorkspaceChangeRepository,
} from "./changes";
import { planConfirmDelete, planKeepItem, planRestore } from "./connectorOps";
import { exportBackup } from "../../client/src/domain/transfer";
import { adelaideDate, adelaideTimestamp } from "../../shared/time";
import {
  CALENDAR_TOKEN_PATTERN,
  DrizzleCalendarFeedRepository,
  calendarFeedUrl,
  createCalendarToken,
  hashCalendarToken,
  workspaceCalendarIcs,
  type CalendarFeedRepository,
} from "./calendar";
import {
  authenticateCompassToken,
  cloudRecordFromStored,
  createCompassKey,
  createWidgetKey,
  emptyCloudRecord,
  saveWorkspace,
  type SteadierRepository,
  WorkspaceConflictError,
} from "./service";
import {
  assertCompassLabel,
  parseCloudWrite,
  ValidationError,
} from "./validation";

export type SteadierSessionUser = {
  id: number;
  name: string | null;
  isCron?: boolean;
};

export type SteadierRouteDependencies = {
  repository?: SteadierRepository;
  changes?: WorkspaceChangeRepository;
  calendar?: CalendarFeedRepository;
  authenticateSession?: (request: Request) => Promise<SteadierSessionUser>;
  /** Widget weather. Tests pass their own; production reads Open-Meteo. */
  weather?: WeatherReader;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>
  ) {
    super(String(body.code ?? status));
  }
}

function noStore(
  _request: Request,
  response: Response,
  next: () => void
): void {
  response.set("Cache-Control", "private, no-store");
  next();
}

function asyncRoute(
  handler: (request: Request, response: Response) => Promise<void>
): (request: Request, response: Response) => void {
  return (request, response) => {
    void handler(request, response).catch(error => {
      if (response.headersSent) return;
      if (error instanceof HttpError) {
        response.status(error.status).json(error.body);
        return;
      }
      if (error instanceof ValidationError) {
        response
          .status(400)
          .json({ code: "INVALID_REQUEST", message: error.message });
        return;
      }
      if (error instanceof ChangeError) {
        const status =
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "INVALID_CHANGE"
              ? 400
              : error.code === "BACKUP_FAILED"
                ? 503
                : 409;
        response
          .status(status)
          .json({ code: error.code, message: error.message });
        return;
      }
      if (error instanceof WorkspaceConflictError) {
        response.status(409).json({ code: error.code, record: error.record });
        return;
      }
      if (
        error instanceof Error &&
        error.name === "CompassAuthenticationError"
      ) {
        response.status(401).json({ code: "UNAUTHORIZED" });
        return;
      }
      if (error instanceof Error && error.name === "CompassKeyLimitError") {
        response
          .status(409)
          .json({ code: "KEY_LIMIT", message: error.message });
        return;
      }
      // Deliberately do not log request headers, bodies, or opaque capabilities.
      response.status(500).json({ code: "SERVER_ERROR" });
    });
  };
}

async function requireSignedInUser(
  request: Request,
  authenticateSession: (request: Request) => Promise<SteadierSessionUser>
): Promise<SteadierSessionUser> {
  let user: SteadierSessionUser;
  try {
    user = await authenticateSession(request);
  } catch {
    throw new HttpError(401, { code: "UNAUTHORIZED" });
  }
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || user.isCron) {
    // Scheduled-task identities are deliberately not owner identities.
    throw new HttpError(403, { code: "FORBIDDEN" });
  }
  return user;
}

/**
 * Bind an authenticated request to the account the client believed it was using.
 * This is intentionally checked after session authentication, so a changed browser
 * cookie cannot cause an old account's queued data to be applied to the new owner.
 */
function requireExpectedOwner(
  request: Request,
  user: SteadierSessionUser
): void {
  const header = request.get("x-steadier-owner");
  if (!header || !/^[1-9]\d*$/.test(header)) {
    throw new HttpError(403, { code: "ACCOUNT_BINDING_REQUIRED" });
  }
  const expectedOwnerId = Number(header);
  if (!Number.isSafeInteger(expectedOwnerId)) {
    throw new HttpError(403, { code: "ACCOUNT_BINDING_REQUIRED" });
  }
  if (expectedOwnerId !== user.id) {
    throw new HttpError(403, {
      code: "ACCOUNT_CHANGED",
      message:
        "The signed-in account differs from this request's expected account.",
    });
  }
}

function requireCookieWriteRequest(request: Request): void {
  if (request.get("x-steadier-request") !== "1") {
    throw new HttpError(403, { code: "REQUEST_GUARD_REQUIRED" });
  }
  const contentType = request.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new HttpError(415, { code: "JSON_REQUIRED" });
  }
}

/**
 * A key request: a label, and optionally a provider and access level. Only a
 * Manus key may carry "Read and changes"; plain keys stay read-only as before.
 */
function parseKeyRequest(body: unknown): {
  label: string;
  provider: "manus" | null;
  access: "read" | "write";
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("request body must be a JSON object.");
  }
  const keys = Object.keys(body);
  if (keys.some(key => !["label", "provider", "access"].includes(key))) {
    throw new ValidationError("Compass key request has unsupported fields.");
  }
  const raw = body as { label?: unknown; provider?: unknown; access?: unknown };
  if (raw.provider !== undefined && raw.provider !== "manus") {
    throw new ValidationError("provider must be manus when given.");
  }
  if (raw.access !== undefined && raw.access !== "read" && raw.access !== "write") {
    throw new ValidationError("access must be read or write.");
  }
  const provider = raw.provider === "manus" ? "manus" : null;
  const access = raw.access === "write" ? "write" : "read";
  if (access === "write" && !provider) {
    throw new ValidationError("Only a Manus key can include changes.");
  }
  return { label: assertCompassLabel(raw.label), provider, access };
}

function parsePositiveId(value: string): number {
  if (!/^\d+$/.test(value))
    throw new ValidationError("key id must be a positive integer.");
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ValidationError("key id must be a positive integer.");
  }
  return id;
}

async function cloudRecordForUser(
  repository: SteadierRepository,
  userId: number
): Promise<CloudRecord> {
  const stored = await repository.readWorkspace(userId);
  return stored ? cloudRecordFromStored(stored) : emptyCloudRecord();
}

function sendsCsv(request: Request): boolean {
  const accept = request.get("accept") ?? "";
  return (
    request.path.endsWith(".csv") ||
    request.query.format === "csv" ||
    /(?:^|,)\s*text\/csv(?:\s*;|\s*,|$)/i.test(accept)
  );
}

function sendCsv(response: Response, record: CloudRecord): void {
  response
    .status(200)
    .set("Content-Type", "text/csv; charset=utf-8")
    .set("Content-Disposition", 'attachment; filename="steadier-sheet.csv"')
    .send(workspaceSheetCsv(record));
}

/**
 * Register all private Steadier endpoints. Tests inject an auth function and
 * in-memory repository; production gets validated Manus sessions and getDb().
 */
export function registerSteadierRoutes(
  app: Express,
  dependencies: SteadierRouteDependencies = {}
): void {
  const production = dependencies.repository
    ? null
    : createProductionRepository();
  const repository = dependencies.repository ?? production!;
  const changes: WorkspaceChangeRepository | null =
    dependencies.changes ?? production ?? null;
  // Tests never reach the internet: weather only when production repositories are in use.
  const readWidgetWeather: WeatherReader = dependencies.weather ?? (production ? readWeather : async () => null);
  const requireChanges = (): WorkspaceChangeRepository => {
    if (!changes) throw new HttpError(503, { code: "UNAVAILABLE" });
    return changes;
  };
  const authenticateSession =
    dependencies.authenticateSession ??
    (async (request: Request): Promise<SteadierSessionUser> =>
      sdk.authenticateRequest(request));

  app.use("/api/steadier", noStore);
  app.use("/api/compass", noStore);

  app.get(
    "/api/steadier/session",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      response.status(200).json({ user: { id: user.id, name: user.name } });
    })
  );

  app.get(
    "/api/steadier/places/search",
    asyncRoute(async (request, response) => {
      await requireSignedInUser(request, authenticateSession);
      const q =
        typeof request.query.q === "string" ? request.query.q.trim() : "";
      if (q.length < 2 || q.length > 200) {
        throw new HttpError(400, {
          code: "INVALID_SEARCH",
          message: "Type 2 to 200 characters to search.",
        });
      }
      try {
        const results = await searchPlaces(q, parseNear(request.query.near));
        response.status(200).json({ results });
      } catch {
        throw new HttpError(502, {
          code: "MAPS_UNAVAILABLE",
          message:
            "Address search is not available right now. Use your current location or paste a map link.",
        });
      }
    })
  );

  app.get(
    "/api/steadier/workspace",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      response.status(200).json(await cloudRecordForUser(repository, user.id));
    })
  );

  app.get(
    "/api/steadier/recoveries",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      response.status(200).json({
        copies: await repository.listWorkspaceRecoveries(user.id, 3),
      });
    })
  );

  app.put(
    "/api/steadier/workspace",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const record = await saveWorkspace(
        repository,
        user.id,
        parseCloudWrite(request.body)
      );
      response.status(200).json(record);
    })
  );

  const signedInSheet = asyncRoute(async (request, response) => {
    const user = await requireSignedInUser(request, authenticateSession);
    requireExpectedOwner(request, user);
    const record = await cloudRecordForUser(repository, user.id);
    if (sendsCsv(request)) {
      sendCsv(response, record);
      return;
    }
    response.status(200).json(compassContext(record));
  });
  app.get("/api/steadier/sheet", signedInSheet);
  app.get("/api/steadier/sheet.csv", signedInSheet);

  app.get(
    "/api/steadier/compass-keys",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      // The widget's key is managed on its own (Settings), not as a connector.
      const keys = await repository.listCompassKeys(user.id);
      response
        .status(200)
        .json({ keys: keys.filter(key => !isWidgetScope(key.scope)) });
    })
  );

  app.post(
    "/api/steadier/compass-keys",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const { label, provider, access } = parseKeyRequest(request.body);
      response
        .status(201)
        .json(
          await createCompassKey(
            repository,
            user.id,
            label,
            new Date(),
            access === "write" ? COMPASS_READ_WRITE_SCOPE : COMPASS_READ_SCOPE,
            provider ? { connectorActor: provider } : {}
          )
        );
    })
  );

  app.delete(
    "/api/steadier/compass-keys/:id",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      await repository.revokeCompassKey(
        user.id,
        parsePositiveId(request.params.id),
        new Date()
      );
      // Owner-scoped and idempotent: never disclose whether another owner's id exists.
      response.status(200).json({ ok: true });
    })
  );

  // ---- Home screen widget (Android): read-only picture of today ----
  app.get(
    "/api/steadier/widget-key",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      const now = Date.now();
      const active = (await repository.listCompassKeys(user.id)).find(
        key => key.scope === WIDGET_SCOPE && key.revokedAt === null && Date.parse(key.expiresAt) > now
      );
      response.status(200).json({ key: active ?? null });
    })
  );

  /** Makes the widget's key (any earlier one stops working). Shown once. */
  app.post(
    "/api/steadier/widget-key",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      response.status(201).json(await createWidgetKey(repository, user.id));
    })
  );

  app.delete(
    "/api/steadier/widget-key",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const now = new Date();
      for (const key of await repository.listCompassKeys(user.id)) {
        if (isWidgetScope(key.scope) && key.revokedAt === null)
          await repository.revokeCompassKey(user.id, key.id, now);
      }
      response.status(200).json({ ok: true });
    })
  );

  /** Weather for Your day on Today: the signed-in owner, a point rounded to 0.1°, else Adelaide. */
  app.get(
    "/api/steadier/weather",
    asyncRoute(async (request, response) => {
      await requireSignedInUser(request, authenticateSession);
      response.set("Cache-Control", "private, no-store");
      const point = roundPoint(request.query.lat, request.query.lng);
      const weather = await (point ? readWidgetWeather(point) : readWidgetWeather()).catch(() => null);
      response.status(200).json({ weather, place: point ? "here" : "Adelaide" });
    })
  );

  /** What the widget draws. Widget key only; reads, never writes. */
  app.get(
    "/api/widget/today",
    asyncRoute(async (request, response) => {
      response.set("Cache-Control", "private, no-store");
      let userId: number;
      try {
        userId = (
          await authenticateCompassToken(repository, request.get("authorization"), new Date(), "widget")
        ).userId;
      } catch (error) {
        if (error instanceof Error && error.name === "CompassAuthenticationError")
          throw new HttpError(401, { code: "UNAUTHORIZED", message: "Reconnect the widget in Steadier: Backups & trial." });
        throw error;
      }
      const record = await cloudRecordForUser(repository, userId);
      const now = new Date();
      const { date, minutes } = adelaideClock(now);
      const pending = changes ? (await changes.listPendingDeletes(userId, "pending").catch(() => [])).length : 0;
      const workspace = record.workspace;
      const counts = attentionCounts(workspace, workspace.tasks, date, minutes, pending);
      const glance = {
        // The phone's position isn't sent here, so "You're at …" items aren't counted.
        today: actNowCount(workspace, workspace.tasks, date, minutes),
        tidyUp: tidyUpCount(counts),
        attention: attentionTotal(counts),
        review: reviewStatus(workspace, date).due ? ("due" as const) : ("done" as const),
      };
      const weather = await readWidgetWeather().catch(() => null);
      response
        .status(200)
        .json(widgetSnapshot(workspace, workspace.tasks, date, minutes, now, { glance, weather }));
    })
  );

  /**
   * Places the phone watches with Steadier closed (2026-11-29). Widget key
   * only; reads, never writes. The phone's position is never sent here.
   */
  app.get(
    "/api/widget/places",
    asyncRoute(async (request, response) => {
      response.set("Cache-Control", "private, no-store");
      let userId: number;
      try {
        userId = (
          await authenticateCompassToken(repository, request.get("authorization"), new Date(), "widget")
        ).userId;
      } catch (error) {
        if (error instanceof Error && error.name === "CompassAuthenticationError")
          throw new HttpError(401, { code: "UNAUTHORIZED", message: "Reconnect the widget in Steadier: Backups & trial." });
        throw error;
      }
      const record = await cloudRecordForUser(repository, userId);
      const workspace = record.workspace;
      response
        .status(200)
        .json(placesSnapshot(workspace, notificationSettings(workspace).quietHours, placeRemindersOn(workspace)));
    })
  );

  // ---- Blocks (2026-12-24): the Android app turns these into alarms ----
  const widgetUser = async (request: Request, accept: "widget" | "widget-voice"): Promise<number> => {
    try {
      return (await authenticateCompassToken(repository, request.get("authorization"), new Date(), accept)).userId;
    } catch (error) {
      if (error instanceof Error && error.name === "CompassAuthenticationError")
        throw new HttpError(401, { code: "UNAUTHORIZED", message: "Reconnect the widget in Steadier: Backups & trial." });
      throw error;
    }
  };

  /** Blocks and their cues for the next 48 hours. Widget key only; reads, never writes. */
  app.get(
    "/api/widget/blocks",
    asyncRoute(async (request, response) => {
      response.set("Cache-Control", "private, no-store");
      const userId = await widgetUser(request, "widget");
      const record = await cloudRecordForUser(repository, userId);
      response.status(200).json(blocksSnapshot(record.workspace, new Date()));
    })
  );

  /**
   * What the phone saved: "where I was" notes, cue responses, Slide/10 more/
   * Stop now taps and whether its cues are on. The mic's key only (the
   * owner's own voice), and each note lands once however often it's sent.
   * No server snapshot: these are the owner's own small additions.
   */
  app.post(
    "/api/widget/blocks/sync",
    asyncRoute(async (request, response) => {
      response.set("Cache-Control", "private, no-store");
      const userId = await widgetUser(request, "widget-voice");
      let sync: PhoneSync;
      try {
        sync = parsePhoneSync(request.body);
      } catch (error) {
        throw new HttpError(400, { code: "INVALID_REQUEST", message: error instanceof Error ? error.message : "Not valid." });
      }
      const now = new Date();
      const today = adelaideDate(now);
      const applied = await applyGuardedChange(
        requireChanges(),
        userId,
        "owner",
        current => {
          const result = applyPhoneSync(current, sync, now, today);
          return { workspace: result.workspace, summary: `Blocks: ${result.notes} note${result.notes === 1 ? "" : "s"} from the phone`, result: result.notes };
        },
        () => now,
        { skipBackup: true }
      );
      const record = await cloudRecordForUser(repository, userId);
      response.status(200).json({ ok: true, notes: applied.result, snapshot: blocksSnapshot(record.workspace, now) });
    })
  );

  const compassRecord = async (request: Request): Promise<CloudRecord> => {
    const credential = await authenticateCompassToken(
      repository,
      request.get("authorization")
    );
    return cloudRecordForUser(repository, credential.userId);
  };

  // ---- Private calendar subscription (Google/Apple/Outlook) ----
  const calendar: CalendarFeedRepository =
    dependencies.calendar ?? new DrizzleCalendarFeedRepository();

  app.get(
    "/api/steadier/calendar-feed",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      response.status(200).json(await calendar.readActiveFeed(user.id));
    })
  );

  /** Creates a new private link; any earlier link stops working. Shown once. */
  app.post(
    "/api/steadier/calendar-feed",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const hideTitles =
        typeof request.body === "object" &&
        request.body !== null &&
        (request.body as { hideTitles?: unknown }).hideTitles === true;
      const token = createCalendarToken();
      await calendar.replaceFeed(
        user.id,
        hashCalendarToken(token),
        hideTitles,
        new Date()
      );
      response.status(201).json({
        url: calendarFeedUrl(token),
        status: await calendar.readActiveFeed(user.id),
      });
    })
  );

  app.delete(
    "/api/steadier/calendar-feed",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      await calendar.revokeFeed(user.id, new Date());
      response.status(200).json({ ok: true });
    })
  );

  /**
   * The subscription itself. Calendar apps cannot sign in, so the unguessable
   * link is the credential (only its hash is stored). Read-only; no notes.
   */
  app.get(
    "/api/calendar/:token/steadier.ics",
    asyncRoute(async (request, response) => {
      const token = String(request.params.token ?? "");
      if (!CALENDAR_TOKEN_PATTERN.test(token))
        throw new HttpError(404, { code: "NOT_FOUND" });
      const feed = await calendar.findActiveFeedByHash(
        hashCalendarToken(token)
      );
      if (!feed) throw new HttpError(404, { code: "NOT_FOUND" });
      const record = await cloudRecordForUser(repository, feed.userId);
      void calendar.touchFeed(feed.id, new Date()).catch(() => undefined);
      response
        .status(200)
        .set("Content-Type", "text/calendar; charset=utf-8")
        .set("Content-Disposition", 'inline; filename="steadier.ics"')
        .set("Cache-Control", "private, max-age=300")
        .set("X-Robots-Tag", "noindex")
        .send(
          workspaceCalendarIcs(record.workspace, {
            hideTitles: feed.hideTitles,
          })
        );
    })
  );

  // ---- Server backups (owner only). Claude can list them but never restore. ----
  app.get(
    "/api/steadier/backups",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      response.status(200).json({
        limit: BACKUP_LIMIT,
        backups: await requireChanges().listWorkspaceBackups(
          user.id,
          BACKUP_LIMIT
        ),
      });
    })
  );

  app.get(
    "/api/steadier/backups/:id/download",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      const backup = await requireChanges().readWorkspaceBackup(
        user.id,
        parsePositiveId(request.params.id)
      );
      if (!backup) throw new HttpError(404, { code: "NOT_FOUND" });
      response
        .status(200)
        .set("Content-Type", "application/json; charset=utf-8")
        .set(
          "Content-Disposition",
          `attachment; filename="steadier-server-backup-${backup.id}.json"`
        )
        .send(exportBackup(backup.workspace));
    })
  );

  app.post(
    "/api/steadier/backups/:id/restore",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const store = requireChanges();
      const backup = await store.readWorkspaceBackup(
        user.id,
        parsePositiveId(request.params.id)
      );
      if (!backup) throw new HttpError(404, { code: "NOT_FOUND" });
      // The current workspace is itself backed up first, so a restore can be undone.
      const applied = await applyGuardedChange(store, user.id, "owner", () =>
        planRestore(backup)
      );
      response.status(200).json({
        ok: true,
        restoredBackupId: backup.id,
        revision: applied.revision,
      });
    })
  );

  /** Manual full export of the current server workspace, importable by Restore. */
  app.get(
    "/api/steadier/export",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      const record = await cloudRecordForUser(repository, user.id);
      response
        .status(200)
        .set("Content-Type", "application/json; charset=utf-8")
        .set(
          "Content-Disposition",
          `attachment; filename="steadier-full-backup-${adelaideDate()}.json"`
        )
        .set("X-Steadier-Exported-At", adelaideTimestamp())
        .send(exportBackup(record.workspace));
    })
  );

  // ---- Claude's delete requests: only the owner can delete or keep. ----
  app.get(
    "/api/steadier/pending-deletes",
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      response.status(200).json({
        pending: await requireChanges().listPendingDeletes(user.id, "pending"),
      });
    })
  );

  const decidePendingDelete = (decision: "delete" | "keep") =>
    asyncRoute(async (request, response) => {
      const user = await requireSignedInUser(request, authenticateSession);
      requireExpectedOwner(request, user);
      requireCookieWriteRequest(request);
      const store = requireChanges();
      const pending = await store.findPendingDelete(
        user.id,
        parsePositiveId(request.params.id)
      );
      if (!pending) throw new HttpError(404, { code: "NOT_FOUND" });
      if (pending.status !== "pending") {
        throw new HttpError(409, { code: "ALREADY_DECIDED" });
      }
      const now = new Date();
      const applied = await applyGuardedChange<unknown>(
        store,
        user.id,
        "owner",
        workspace =>
          decision === "delete"
            ? planConfirmDelete(workspace, pending, now)
            : planKeepItem(workspace, pending, now)
      );
      response
        .status(200)
        .json({ ok: true, decision, revision: applied.revision });
    });
  app.post(
    "/api/steadier/pending-deletes/:id/confirm",
    decidePendingDelete("delete")
  );
  app.post(
    "/api/steadier/pending-deletes/:id/keep",
    decidePendingDelete("keep")
  );

  app.get(
    "/api/compass/context",
    asyncRoute(async (request, response) => {
      // This path never calls session auth; only opaque read capability Bearer tokens work.
      response.status(200).json(compassContext(await compassRecord(request)));
    })
  );

  app.get(
    "/api/compass/sheet.csv",
    asyncRoute(async (request, response) => {
      sendCsv(response, await compassRecord(request));
    })
  );

  app.get(
    "/api/health",
    asyncRoute(async (_request, response) => {
      try {
        await repository.checkSchema();
        response.status(200).json({ status: "ok" });
      } catch {
        response.status(503).json({ status: "unavailable" });
      }
    })
  );
}
