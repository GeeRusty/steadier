/**
 * Zones (2026-12-27): your Blocks, seen from the Calendar. A zone is a block
 * on a day ("should"); the tasks placed inside it are what you "will" do.
 * Each zone has a tray: its tasks not placed yet. Back to tray reuses Not now
 * (the pass-over count, then Still on / Dropped). Nothing here is ever
 * overdue, missed or scored.
 */
import { recordNotNow } from "./anchorPlanning";
import { blocksOf, dayBlocks, type BlocksStore, type DayBlock, type TrayEvent, type TrayReason } from "./blocks";
import { isBookedAnchorSchedule, minutesToTime, shiftDays, slotMinutes, timeToMinutes } from "./time";
import type { Task, Workspace } from "./types";

export const TRAY_REASON_WORDS: Record<TrayReason, string> = {
  moved: "Moved",
  blocked: "Blocked",
  "not-today": "Not today",
  "done-early": "Done early",
};
export const TRAY_EVENT_DAYS = 90;

export interface ZoneBand {
  block: DayBlock;
  /** Minutes in the zone not taken by a booking or a placed task. */
  freeMinutes: number;
}

export interface TimedSpan {
  start: number;
  minutes: number;
}

/** Tasks that can wait in a tray: open, not booked, not repeating. */
export function trayable(task: Task): boolean {
  return (
    task.state !== "done" &&
    task.state !== "someday" &&
    !task.droppedAt &&
    !task.schedule.repeat &&
    !isBookedAnchorSchedule(task.schedule)
  );
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/** Free minutes inside [start, end) once the timed spans are taken out (overlaps counted once). */
export function freeMinutes(start: number, end: number, spans: TimedSpan[]): number {
  const cuts = spans
    .map(s => [Math.max(start, s.start), Math.min(end, s.start + s.minutes)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let taken = 0;
  let reach = start;
  for (const [a, b] of cuts) {
    if (b <= reach) continue;
    taken += b - Math.max(a, reach);
    reach = b;
  }
  return Math.max(0, end - start - taken);
}

/** The day's zones with their free time. `spans` are that day's timed bookings and tasks. */
export function zoneBands(store: BlocksStore, day: string, spans: TimedSpan[]): ZoneBand[] {
  return dayBlocks(store, day).map(block => ({ block, freeMinutes: freeMinutes(block.start, block.end, spans) }));
}

/** The zone a tray shows: the one on now, else the next one today, else the first of the day. */
export function trayZone(bands: ZoneBand[], minute: number | null): ZoneBand | null {
  if (!bands.length) return null;
  if (minute === null) return bands[0];
  const on = bands.filter(b => b.block.start <= minute && minute < b.block.end);
  if (on.length) return on.reduce((a, b) => (b.block.start >= a.block.start ? b : a));
  return bands.find(b => b.block.start > minute) ?? null;
}

/** A zone's tray: its tasks with no time yet, for that day or no day. That day's first. */
export function trayFor(tasks: Task[], blockId: string, day: string): Task[] {
  return tasks
    .filter(t => t.zoneId === blockId && trayable(t) && !t.schedule.time && (!t.schedule.date || t.schedule.date <= day))
    .sort((a, b) => Number(b.schedule.date === day) - Number(a.schedule.date === day) || a.createdAt.localeCompare(b.createdAt));
}

/** Tasks of this zone placed inside it that day (they can go back to the tray). */
export function placedIn(tasks: Task[], band: DayBlock, day: string): Task[] {
  return tasks
    .filter(t => {
      if (t.zoneId !== band.block.id || !trayable(t) || t.schedule.date !== day || !t.schedule.time) return false;
      const start = timeToMinutes(t.schedule.time);
      return overlap(start, start + slotMinutes(t), band.start, band.end) > 0;
    })
    .sort((a, b) => (a.schedule.time ?? "").localeCompare(b.schedule.time ?? ""));
}

/** The first gap in the zone long enough for the task, from `from` on (5-minute steps). */
export function nextFreeStart(band: DayBlock, length: number, spans: TimedSpan[], from: number): number | null {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let at = Math.ceil(Math.max(band.start, from) / 5) * 5;
  while (at + length <= band.end) {
    const clash = sorted.find(s => overlap(at, at + length, s.start, s.start + s.minutes) > 0);
    if (!clash) return at;
    at = Math.ceil((clash.start + clash.minutes) / 5) * 5;
  }
  return null;
}

/** Tap Place: the task goes into the first free spot in its zone. Null = no room left. */
export function placeFromTray(
  workspace: Workspace,
  taskId: string,
  band: DayBlock,
  day: string,
  spans: TimedSpan[],
  from: number,
  at: string
): Workspace | null {
  const task = workspace.tasks.find(t => t.id === taskId);
  if (!task || !trayable(task)) return null;
  const length = Math.min(slotMinutes(task), band.end - band.start);
  const start = nextFreeStart(band, length, spans, from);
  if (start === null) return null;
  const placed: Task = {
    ...task,
    schedule: { ...task.schedule, date: day, time: minutesToTime(start), fixed: false },
    updatedAt: at,
    history: [...task.history, { at, text: `Placed in ${band.block.name} at ${minutesToTime(start)}` }].slice(-1000),
  };
  return { ...workspace, tasks: workspace.tasks.map(t => (t.id === taskId ? placed : t)) };
}

/**
 * Back to tray: the task loses its time (and day) and waits in its zone's
 * tray. Same as Not now: the pass-over count goes up, and past the
 * threshold Steadier asks Still on / Dropped as usual.
 */
export function backToTray(workspace: Workspace, taskId: string, day: string, at: string, eventId: string): Workspace {
  const task = workspace.tasks.find(t => t.id === taskId);
  if (!task || !task.zoneId || !trayable(task)) return workspace;
  const store = blocksOf(workspace);
  if (!store.blocks.some(b => b.id === task.zoneId)) return workspace;
  const moved = recordNotNow({ ...task, schedule: { ...task.schedule, date: null, time: null } }, at);
  const event: TrayEvent = { id: eventId, taskId, blockId: task.zoneId, date: day, reason: null, at };
  const from = shiftDays(day, -TRAY_EVENT_DAYS);
  const trayEvents = [...(store.trayEvents ?? []).filter(e => e.date >= from), event];
  return {
    ...workspace,
    tasks: workspace.tasks.map(t => (t.id === taskId ? moved : t)),
    blocks: { ...store, trayEvents },
  };
}

/** The optional one-tap reason. Tapping the same one again takes it away. */
export function setTrayReason(workspace: Workspace, eventId: string, reason: TrayReason): Workspace {
  const store = blocksOf(workspace);
  if (!store.trayEvents?.some(e => e.id === eventId)) return workspace;
  return {
    ...workspace,
    blocks: {
      ...store,
      trayEvents: store.trayEvents.map(e => (e.id === eventId ? { ...e, reason: e.reason === reason ? null : reason } : e)),
    },
  };
}

export function setTaskZone(task: Task, blockId: string | null, at: string): Task {
  if ((task.zoneId ?? null) === blockId) return task;
  const { zoneId: _old, ...rest } = task;
  return { ...rest, ...(blockId ? { zoneId: blockId } : {}), updatedAt: at };
}

/**
 * Weekly reset: one line per zone, only what happened, as words.
 * "Admin: 3 done. Back to tray mostly: Blocked." Never planned against done.
 */
export function zoneWeekLines(workspace: Workspace, today: string): string[] {
  const store = blocksOf(workspace);
  const from = shiftDays(today, -6);
  const lines: string[] = [];
  for (const block of store.blocks) {
    const done = workspace.tasks.filter(
      t => t.zoneId === block.id && t.state === "done" && t.completedAt && t.completedAt.slice(0, 10) >= from && t.completedAt.slice(0, 10) <= today
    ).length;
    const reasons = new Map<TrayReason, number>();
    for (const e of store.trayEvents ?? [])
      if (e.blockId === block.id && e.reason && e.date >= from && e.date <= today) reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
    const top = [...reasons].sort((a, b) => b[1] - a[1] || TRAY_REASON_WORDS[a[0]].localeCompare(TRAY_REASON_WORDS[b[0]]));
    if (!done && !top.length) continue;
    const parts = [`${block.name}:`];
    if (done) parts.push(`${done} done.`);
    if (top.length) {
      const best = top.filter(([, n]) => n === top[0][1]).slice(0, 2).map(([r]) => TRAY_REASON_WORDS[r]);
      parts.push(`Back to tray mostly: ${best.join(", ")}.`);
    }
    lines.push(parts.join(" "));
  }
  return lines;
}

/** Zones a task can belong to: the blocks still in use, by name. */
export function zoneChoices(store: BlocksStore): { id: string; name: string }[] {
  return store.blocks
    .filter(b => !b.retiredAt)
    .map(b => ({ id: b.id, name: b.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
