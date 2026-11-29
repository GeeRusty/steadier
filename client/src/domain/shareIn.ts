/**
 * Sharing into Steadier from Android's share sheet (owner, 29 Nov 2026).
 * The share opens the + capture sheet with Task · Idea · Note; nothing is
 * saved until the owner taps Save. The link is kept apart from the wording,
 * so quick add never reads dates or repeats out of a web address.
 */
import { createTask } from "./engine";
import { addFrontOfMind, newFrontOfMindId } from "./frontOfMind";
import { captureSessionProject, placeInProject } from "./captureTo";
import { settleCardState } from "./taskCard";
import { firstLink, readShare, type ItemLink, type SharedIn } from "./links";
import type { DailyLogEntry, Task, Workspace } from "./types";

export type ShareKind = "task" | "idea" | "note";

export const SHARE_STORE_KEY = "steadier.share.pending.v1";
/** A share waits this long (e.g. through sign-in) before it's dropped. */
export const SHARE_KEEP_MS = 30 * 60_000;

export interface PendingShare extends SharedIn {
  /** A photo is waiting in the share inbox. */
  photo: boolean;
  at: number;
}

/** Reads ?share=1&title=…&text=… (and &photo=1). Null when it isn't a share. */
export function shareFromQuery(search: string, now = Date.now()): PendingShare | null {
  const q = new URLSearchParams(search);
  if (q.get("share") !== "1") return null;
  const shared = readShare(q.get("title") ?? "", q.get("text") ?? q.get("url") ?? "");
  const photo = q.get("photo") === "1";
  if (!shared.wording && !shared.link && !shared.text.trim() && !photo) return null;
  return { ...shared, photo, at: now };
}

export const SHARE_QUERY_KEYS = ["share", "title", "text", "url", "photo", "shared"];

export function parsePendingShare(raw: string | null, now = Date.now()): PendingShare | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as PendingShare;
    if (!v || typeof v.at !== "number" || now - v.at > SHARE_KEEP_MS || now < v.at - 60_000) return null;
    const again = readShare(v.link?.title ?? "", v.text ?? "");
    return {
      wording: typeof v.wording === "string" ? v.wording.slice(0, 300) : again.wording,
      link: again.link,
      text: again.text,
      photo: v.photo === true,
      at: v.at,
    };
  } catch {
    return null;
  }
}

/** The rest of the shared text, when it says more than the wording and the link. */
export function shareExtra(shared: SharedIn): string {
  let rest = shared.text;
  // The kept link (as shared, before tidying) is shown on its own line.
  if (shared.link) {
    const raw = firstLink(rest);
    if (raw) rest = rest.replace(raw, " ");
  }
  rest = rest.trim();
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  if (!rest || norm(rest) === norm(shared.wording) || norm(rest) === norm(shared.link?.title ?? "")) return "";
  return rest.slice(0, 10_000);
}

const HISTORY = "Shared into Steadier.";

function newId(prefix: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return `${prefix}-${c.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface ShareSave {
  kind: ShareKind;
  wording: string;
  link: ItemLink | null;
  extra: string;
  stamp: string;
  day: string;
}

/**
 * Saves a confirmed share. A task lands not ready (for Sort) and, during a
 * capture session, in that project. Returns null when nothing was saved.
 */
export function saveShare(workspace: Workspace, s: ShareSave): { workspace: Workspace; id: string } | null {
  const wording = s.wording.replace(/\s+/g, " ").trim();
  if (!wording) return null;
  const link = s.link ? { ...s.link } : null;
  if (s.kind === "task") {
    const base = createTask(
      { id: newId("task"), title: wording.slice(0, 500), notes: s.extra.slice(0, 20_000), state: "inbox", history: [{ at: s.stamp, text: HISTORY }], createdAt: s.stamp, updatedAt: s.stamp },
      s.stamp
    );
    let task: Task = { ...base, createdAt: s.stamp, updatedAt: s.stamp, actionConfirmed: false, ...(link ? { link } : {}) };
    const project = captureSessionProject(workspace);
    if (project) task = placeInProject(task, project, true, s.stamp);
    task = settleCardState(task);
    return { workspace: { ...workspace, tasks: [...workspace.tasks, task] }, id: task.id };
  }
  if (s.kind === "idea") {
    const id = newFrontOfMindId();
    const next = addFrontOfMind(workspace, id, wording.slice(0, 500), s.stamp, { notes: s.extra, note: HISTORY, link });
    return next === workspace ? null : { workspace: next, id };
  }
  const text = [wording, s.extra].filter(Boolean).join("\n\n").slice(0, 10_000);
  const entry: DailyLogEntry = { id: newId("note"), date: s.day, text, createdAt: s.stamp, updatedAt: s.stamp, ...(link ? { link } : {}) };
  return { workspace: { ...workspace, dailyLog: [entry, ...(workspace.dailyLog ?? [])] }, id: entry.id };
}
