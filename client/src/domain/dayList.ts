/**
 * The day under the barrels on Today (owner, 30 Dec 2026): blocks in time
 * order with their tasks under them, bookings outside any block, and the free
 * gaps. Order is by time only. Read only: nothing here changes data.
 */
import { blocksOf, currentBlock, dayBlocks, phaseOf, type DayBlock } from "./blocks";
import { buildCalendar } from "./calendarModel";
import { freeGaps } from "./dayBarrel";
import { iconTitle } from "./taskIcon";
import { DEFAULT_PLANNING, minutesToTime, formatTime, slotMinutes, timeToMinutes } from "./time";
import type { Task, Workspace } from "./types";
import { freeMinutes, placedIn, trayFor, type TimedSpan } from "./zones";

export interface DayTask {
  taskId: string;
  title: string;
  /** null = in the block's tray, no time yet. */
  start: number | null;
  end: number | null;
  done: boolean;
  booked: boolean;
  repeating: boolean;
  /** A later turn of a repeating task: it can be opened, not ticked from here. */
  later: boolean;
}

export interface BlockEntry {
  kind: "block";
  start: number;
  block: DayBlock;
  /** Free minutes in the block; for the one on now, counted from now. */
  free: number;
  /** "ended", "done", "on now" or "". */
  state: string;
  tasks: DayTask[];
}
export type DayEntry = BlockEntry | { kind: "task"; start: number; task: DayTask } | { kind: "free"; start: number; end: number };

export interface DayList {
  current: BlockEntry | null;
  /** Started already (today), or the whole of a past day. */
  past: DayEntry[];
  ahead: DayEntry[];
  /** Another day's tasks with no clock time. Today's stay in Any time today. */
  anyTime: DayTask[];
}

/** "7:25–9am", "11:30am–1:30pm" */
export function spanText(start: number, end: number): string {
  const text = (m: number) => formatTime(minutesToTime(m % 1440)).replace(" ", "");
  const a = text(start);
  const b = text(end);
  return `${a.slice(-2) === b.slice(-2) && end - start < 720 ? a.slice(0, -2) : a}–${b}`;
}

const overlap = (a: number, b: number, c: number, d: number) => Math.min(b, d) - Math.max(a, c);

/** The block a timed task sits in: the one it shares most time with, or none. */
export function blockFor(start: number, end: number, blocks: DayBlock[]): DayBlock | null {
  let best: DayBlock | null = null;
  let most = 0;
  for (const b of blocks) {
    const shared = overlap(start, end, b.start, b.end);
    if (shared > most) {
      best = b;
      most = shared;
    }
  }
  return best;
}

/**
 * `running` = tasks with their own Now card: left out here unless they sit in
 * the block that's on, so nothing shows twice.
 */
export function dayList(workspace: Workspace, tasks: Task[], day: string, today: string, minute: number, running: ReadonlySet<string> = new Set()): DayList {
  const isToday = day === today;
  const blocks = dayBlocks(blocksOf(workspace), day);
  const on = isToday ? currentBlock(blocks, minute) : null;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const cal = buildCalendar(tasks, workspace.projects, [day], today)[0];
  const spans: TimedSpan[] = (cal?.timed ?? [])
    .filter(i => i.kind !== "deadline" && i.start != null && i.minutes != null)
    .map(i => ({ start: i.start!, minutes: i.minutes! }));

  const timed = new Map<string, DayTask & { start: number; end: number }>();
  for (const i of cal?.timed ?? []) {
    if ((i.kind !== "slot" && i.kind !== "projected") || i.start == null || !i.taskId) continue;
    const task = byId.get(i.taskId);
    if (!task || task.droppedAt || task.state === "someday") continue;
    const seen = timed.get(i.taskId);
    if (seen && seen.start <= i.start) continue;
    timed.set(i.taskId, {
      taskId: i.taskId,
      title: i.title,
      start: i.start,
      end: i.start + Math.max(5, i.minutes ?? 30),
      done: !!i.done || task.state === "done",
      booked: !!i.fixed,
      repeating: !!i.repeating || !!task.schedule.repeat,
      later: i.kind === "projected",
    });
  }

  // Placed from a block's tray: it has a time but isn't a booking, so the
  // calendar list above leaves it out.
  for (const b of blocks)
    for (const t of placedIn(tasks, b, day)) {
      if (timed.has(t.id)) continue;
      const start = timeToMinutes(t.schedule.time!);
      timed.set(t.id, { taskId: t.id, title: iconTitle(t), start, end: start + slotMinutes(t), done: false, booked: false, repeating: false, later: false });
    }

  const under = new Map<string, DayTask[]>(blocks.map(b => [b.block.id, []]));
  const loose: DayEntry[] = [];
  for (const t of [...timed.values()].sort((a, b) => a.start - b.start)) {
    const home = blockFor(t.start, t.end, blocks);
    if (running.has(t.taskId) && (!on || home !== on)) continue;
    if (home) under.get(home.block.id)!.push(t);
    else loose.push({ kind: "task", start: t.start, task: t });
  }
  // A task put in a block with no time yet waits under it, today and later.
  const placed = new Set(timed.keys());
  if (day >= today)
    for (const b of blocks)
      for (const t of trayFor(tasks, b.block.id, day)) {
        if (placed.has(t.id) || running.has(t.id) || (!isToday && t.schedule.date && t.schedule.date !== day)) continue;
        placed.add(t.id);
        under.get(b.block.id)!.push({ taskId: t.id, title: iconTitle(t), start: null, end: null, done: false, booked: false, repeating: false, later: false });
      }

  const entryOf = (b: DayBlock): BlockEntry => ({
    kind: "block",
    start: b.start,
    block: b,
    free: freeMinutes(b === on ? Math.max(b.start, minute) : b.start, b.end, spans),
    state: b.done ? "done" : day < today ? "" : !isToday ? "" : phaseOf(b, minute) === "past" ? "ended" : phaseOf(b, minute) === "on" ? "on now" : "",
    tasks: under.get(b.block.id)!,
  });
  const entries: DayEntry[] = [...blocks.filter(b => b !== on).map(entryOf), ...loose];

  const planning = workspace.planning ?? DEFAULT_PLANNING;
  if (day >= today) {
    const busy = [...blocks.map(b => ({ start: b.start, end: b.end })), ...[...timed.values()].filter(t => !t.done)];
    const from = timeToMinutes(planning.dayStart);
    for (const g of freeGaps(busy, isToday ? Math.max(from, Math.ceil(minute / 5) * 5) : from, timeToMinutes(planning.dayEnd)))
      entries.push({ kind: "free", start: g.start, end: g.start + g.minutes });
  }
  entries.sort((a, b) => a.start - b.start || Number(b.kind === "block") - Number(a.kind === "block"));
  const started = (e: DayEntry) => day < today || (isToday && e.kind !== "free" && e.start <= minute);

  const anyTime: DayTask[] = isToday
    ? []
    : tasks
        .filter(t => t.schedule.date === day && !t.schedule.time && !placed.has(t.id) && !t.droppedAt && t.state !== "done" && t.state !== "someday")
        .map(t => ({ taskId: t.id, title: iconTitle(t), start: null, end: null, done: false, booked: false, repeating: !!t.schedule.repeat, later: false }));
  return { current: on ? entryOf(on) : null, past: entries.filter(started), ahead: entries.filter(e => !started(e)), anyTime };
}
