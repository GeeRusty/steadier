/**
 * Time and starting aids (31 Dec 2026): sounds, icons, the pie timer, Just
 * 5 min, the block heads-up, the block wrap-up and the job photo. Every switch
 * lives here and is shown in one place (Notifications & sounds). No scores,
 * no streaks, nothing overdue.
 */
import { inQuietHours, notificationSettings } from "./notifications";
import { adelaideClock, minutesToTime } from "./time";
import { buildCalendar } from "./calendarModel";
import type { Task, Workspace } from "./types";

export interface AidSettings {
  startChime: boolean;
  endChime: boolean;
  fiveChime: boolean;
  spokenHeadsUp: boolean;
  pie: boolean;
  five: boolean;
  headsUp: boolean;
  wrapUp: boolean;
  jobPhoto: boolean;
}
/** A "Just 5 min" running, or ended and waiting for Continue or Stop. */
export interface FiveTimer {
  taskId: string;
  /** Epoch milliseconds. */
  endsAt: number;
}
export interface TimeAids {
  settings?: Partial<AidSettings>;
  five?: FiveTimer;
}

export const DEFAULT_AIDS: AidSettings = {
  startChime: true,
  endChime: true,
  fiveChime: true,
  spokenHeadsUp: false,
  pie: true,
  five: true,
  headsUp: true,
  wrapUp: true,
  jobPhoto: true,
};
export const FIVE_MS = 5 * 60_000;
/** An ended timer nobody answered goes away by itself. */
export const FIVE_FORGET_MS = 6 * 3_600_000;
export function aidSettings(workspace: Pick<Workspace, "aids">): AidSettings {
  return { ...DEFAULT_AIDS, ...(workspace.aids?.settings ?? {}) };
}

export function setAid<K extends keyof AidSettings>(workspace: Workspace, key: K, value: AidSettings[K]): Workspace {
  return { ...workspace, aids: { ...(workspace.aids ?? {}), settings: { ...(workspace.aids?.settings ?? {}), [key]: value } } };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function validateAids(value: unknown): TimeAids {
  if (!isRecord(value) || Object.keys(value).some(k => k !== "settings" && k !== "five")) throw new Error("aids is not valid.");
  const out: TimeAids = {};
  if (value.settings !== undefined) {
    if (!isRecord(value.settings)) throw new Error("aids settings are not valid.");
    for (const [key, on] of Object.entries(value.settings))
      if (!(key in DEFAULT_AIDS) || typeof on !== "boolean") throw new Error("aids settings must be true or false.");
    out.settings = { ...value.settings } as Partial<AidSettings>;
  }
  if (value.five !== undefined) {
    const f = value.five;
    if (!isRecord(f) || typeof f.taskId !== "string" || !f.taskId || f.taskId.length > 128 || !Number.isSafeInteger(f.endsAt) || (f.endsAt as number) < 0)
      throw new Error("aids five is not valid.");
    out.five = { taskId: f.taskId, endsAt: f.endsAt as number };
  }
  return out;
}

// ---- Just 5 min ----

export function startFive(workspace: Workspace, taskId: string, nowMs: number): Workspace {
  if (!openTask(workspace, taskId)) return workspace;
  return { ...workspace, aids: { ...(workspace.aids ?? {}), five: { taskId, endsAt: nowMs + FIVE_MS } } };
}

export function stopFive(workspace: Workspace): Workspace {
  if (!workspace.aids?.five) return workspace;
  const { five: _gone, ...aids } = workspace.aids;
  return { ...workspace, aids };
}

const openTask = (workspace: Workspace, taskId: string): Task | undefined =>
  workspace.tasks.find(t => t.id === taskId && t.state !== "done" && !t.droppedAt);

/** The 5-minute timer to show, or null (none, its task is finished or gone, or long forgotten). */
export function fiveNow(workspace: Workspace, nowMs: number): { task: Task; endsAt: number; ended: boolean } | null {
  const five = workspace.aids?.five;
  if (!five || nowMs - five.endsAt > FIVE_FORGET_MS) return null;
  const task = openTask(workspace, five.taskId);
  return task ? { task, endsAt: five.endsAt, ended: nowMs >= five.endsAt } : null;
}

// ---- Quiet ----

export function setTaskQuiet(task: Task, quiet: boolean, at: string): Task {
  if (Boolean(task.quiet) === quiet) return task;
  const { quiet: _old, ...rest } = task;
  return { ...rest, ...(quiet ? { quiet: true as const } : {}), updatedAt: at };
}

/** A day's bookings marked quiet, in minutes from midnight. */
export function quietSpans(workspace: Pick<Workspace, "tasks" | "projects">, day: string): { start: number; end: number }[] {
  const quiet = workspace.tasks.filter(t => t.quiet);
  if (!quiet.length) return [];
  const [cal] = buildCalendar(quiet, workspace.projects, [day], day);
  return (cal?.timed ?? [])
    .filter(i => (i.kind === "slot" || i.kind === "projected") && !i.done && i.start != null)
    .map(i => ({ start: i.start!, end: i.start! + Math.max(5, i.minutes ?? 30) }));
}

/** No sound right now: quiet hours, or a booking marked quiet is on. */
export function isQuiet(workspace: Workspace, now: Date): boolean {
  const clock = adelaideClock(now);
  if (inQuietHours(notificationSettings(workspace), minutesToTime(clock.minutes))) return true;
  return quietSpans(workspace, clock.date).some(s => s.start <= clock.minutes && clock.minutes < s.end);
}

/** Takes these additions out, for a rollback to a version that can't read them. */
export function downgradeAids(workspace: Workspace): { workspace: Workspace; changed: number } {
  let changed = 0;
  const tasks = workspace.tasks.map(t => {
    if (t.icon === undefined && t.quiet === undefined) return t;
    changed++;
    const { icon: _i, quiet: _q, ...rest } = t;
    return rest;
  });
  const { aids, ...rest } = workspace;
  if (aids) changed++;
  const next: Workspace = { ...rest, tasks };
  if (next.blocks?.phone?.chimes !== undefined) {
    changed++;
    const { chimes: _c, ...phone } = next.blocks.phone;
    next.blocks = { ...next.blocks, phone };
  }
  return { workspace: next, changed };
}
