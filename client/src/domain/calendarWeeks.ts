/**
 * Calendar › Weeks (4 Dec 2026): this week plus the next 1–3, for planning
 * ahead. Each day is a box: bookings first with their time, then the rest.
 */
import { iconTitle } from "./taskIcon";
import type { CalendarDay, CalendarItem } from "./calendarModel";
import { effectiveTaskRole } from "./linkCheck";
import { isIdea } from "./taskCard";
import { upkeepDue, type UpkeepItem } from "./assets";
import { clockAmPm, minutesToTime } from "./time";
import type { Task, Workspace } from "./types";

export const WEEKS_STORAGE_KEY = "steadier.calendar-weeks.v1";
export type WeeksCount = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const WEEKS_CHOICES: WeeksCount[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** How many weeks this device shows: remembered, else 2 on a phone and 4 on a wider screen. */
export function readWeeks(narrow: boolean, readValue: (key: string) => string | null = key => window.localStorage.getItem(key)): WeeksCount {
  try {
    const n = Number(readValue(WEEKS_STORAGE_KEY));
    if (Number.isInteger(n) && n >= 1 && n <= 8) return n as WeeksCount;
  } catch {
    /* storage unavailable: use the default */
  }
  return narrow ? 2 : 4;
}

export function persistWeeks(n: WeeksCount, writeValue: (key: string, value: string) => void = (key, value) => window.localStorage.setItem(key, value)): void {
  try {
    writeValue(WEEKS_STORAGE_KEY, String(n));
  } catch {
    /* a private window can refuse; the choice just isn't remembered */
  }
}

export interface WeeksEntry {
  key: string;
  title: string;
  /** "9am", "4:30pm" for bookings and timed deadlines; null for the rest. */
  time: string | null;
  taskId?: string;
  projectId?: string;
  /** Imperative work: the green bar. */
  green: boolean;
  /** Runs into another fixed booking that day. */
  clash: boolean;
  /** Flexible: can be carried to another day. Bookings and obligations can't. */
  movable: boolean;
  done: boolean;
  /** Bills, renewals, birthdays: quiet. */
  quiet: boolean;
}

const FLEXIBLE_KINDS = new Set(["planned-date", "window"]);

/**
 * One day's box. Bookings (and timed deadlines) first by time, then all-day
 * bookings, then dated flexible work and deadlines, then bills, renewals and
 * birthdays. A flexible window shows once, on its first day in view.
 */
export function weeksEntries(
  day: CalendarDay,
  workspace: Workspace,
  taskById: Map<string, Task>,
  firstDate: string
): WeeksEntry[] {
  const fixedTimed = day.timed.filter(i => i.fixed && i.kind !== "deadline" && i.start !== undefined);
  const clashes = new Set<string>();
  for (const a of fixedTimed) {
    for (const b of fixedTimed) {
      if (a === b || a.done || b.done) continue;
      const aEnd = a.start! + Math.max(1, a.minutes ?? 0);
      const bEnd = b.start! + Math.max(1, b.minutes ?? 0);
      if (a.start! < bEnd && b.start! < aEnd) clashes.add(a.id);
    }
  }
  const entry = (item: CalendarItem, time: string | null, quiet = false): WeeksEntry => {
    const task = item.taskId ? taskById.get(item.taskId) : undefined;
    return {
      key: `${item.id}-${item.kind}-${day.date}`,
      title: item.title,
      time,
      taskId: item.taskId,
      projectId: item.projectId,
      green: !!task && effectiveTaskRole(task, workspace) === "direction",
      clash: clashes.has(item.id),
      movable:
        !!task &&
        FLEXIBLE_KINDS.has(item.kind) &&
        !item.fixed &&
        !item.done &&
        !item.windowProjected &&
        task.state !== "done" &&
        !task.schedule.repeat,
      done: !!item.done || task?.state === "done",
      quiet,
    };
  };
  const timed = [...day.timed]
    .filter(i => i.start !== undefined)
    .sort((a, b) => a.start! - b.start! || a.title.localeCompare(b.title))
    .map(i => entry(i, clockAmPm(minutesToTime(i.start!))));
  const allDay = day.allDay.map(i => entry(i, null));
  const markers = day.dateMarkers
    .filter(i => {
      if (i.kind !== "window") return true;
      const start = i.windowCarried ? day.date : i.windowStart ?? day.date;
      return day.date === (start < firstDate ? firstDate : start);
    })
    .map(i => entry(i, null));
  const falldue = day.falldue.map(i => entry(i, null, true));
  return [...timed, ...allDay, ...markers, ...falldue];
}

export interface TrayEntry {
  key: string;
  title: string;
  /** "Upkeep due" under upkeep; nothing under tasks. */
  note: string;
  taskId?: string;
  upkeep?: UpkeepItem;
}

/** Flexible work with no day yet: open, not booked, no window, no repeat. */
export function undatedTasks(tasks: Task[]): Task[] {
  return tasks
    .filter(
      t =>
        t.state !== "done" &&
        t.state !== "someday" &&
        !t.droppedAt &&
        !isIdea(t) &&
        !t.schedule.date &&
        !t.schedule.fixed &&
        !t.schedule.flexibleWindow &&
        !t.schedule.repeat
    )
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The tray under (or beside) the weeks: undated flexible work, then upkeep due. */
export function weeksTray(workspace: Workspace, today: string, allTasks: Task[] = workspace.tasks ?? []): TrayEntry[] {
  const tasks = undatedTasks(allTasks).map(t => ({ key: `task-${t.id}`, title: iconTitle(t), note: "", taskId: t.id }));
  const byId = new Map(allTasks.map(t => [t.id, t]));
  const upkeep = upkeepDue(workspace, today)
    .filter(item => item.kind !== "reading" && !!item.refId)
    .filter(item => {
      const linked = item.taskId ? byId.get(item.taskId) : undefined;
      // Already on a day (or booked): it's in the weeks, not the tray.
      return !linked || (!linked.schedule.date && !linked.schedule.fixed && linked.state !== "done");
    })
    .map(item => ({ key: `upkeep-${item.key}`, title: `${item.assetName}: ${item.what}`, note: "Upkeep due", taskId: item.taskId ?? undefined, upkeep: item }));
  const inTasks = new Set(tasks.map(t => t.taskId));
  return [...tasks, ...upkeep.filter(u => !u.taskId || !inTasks.has(u.taskId))];
}

/** Give a flexible task a day (no time): its window, if any, is replaced by the day. */
export function setTaskDay(task: Task, date: string, stamp: string, verb: string): Task {
  const { flexibleWindow: _w, ...schedule } = task.schedule;
  return {
    ...task,
    updatedAt: stamp,
    schedule: { ...schedule, date, missedHandled: null },
    history: [...task.history, { at: stamp, text: `${verb} for ${date} on Calendar › Weeks.` }].slice(-1000),
  };
}

/** "today", "tomorrow" or "10 Dec 2026": the day a Weeks drop puts in a capture draft. */
export function upkeepDayText(date: string, today: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const next = new Date(Date.UTC(ty, tm - 1, td + 1)).toISOString().slice(0, 10);
  if (date === today) return "today";
  if (date === next) return "tomorrow";
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

/**
 * Month (4 Dec 2026, replaces the old Month view): whole calendar months in
 * the same day boxes as Weeks. "this" is the shown month; "next" adds the
 * month after it; "last" adds the month before it, to compare.
 */
export type MonthSpan = "this" | "next" | "last";
export const MONTH_SPAN_KEY = "steadier.calendar-month-span.v1";
export const MONTH_SPANS: { span: MonthSpan; label: string }[] = [
  { span: "this", label: "This month" },
  { span: "next", label: "This & next" },
  { span: "last", label: "Last & this" },
];

export function readMonthSpan(readValue: (key: string) => string | null = key => window.localStorage.getItem(key)): MonthSpan {
  try {
    const v = readValue(MONTH_SPAN_KEY);
    if (v === "this" || v === "next" || v === "last") return v;
  } catch {
    /* storage unavailable */
  }
  return "this";
}

export function persistMonthSpan(span: MonthSpan, writeValue: (key: string, value: string) => void = (key, value) => window.localStorage.setItem(key, value)): void {
  try {
    writeValue(MONTH_SPAN_KEY, span);
  } catch {
    /* not remembered */
  }
}

/** "2026-12" plus or minus whole months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

const DAY_MS = 86_400_000;
function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
function utc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Monday-to-Sunday dates that cover one calendar month (4 to 6 weeks). */
export function monthGridDates(month: string): string[] {
  const first = utc(`${month}-01`);
  const lastDay = utc(`${shiftMonth(month, 1)}-01`) - DAY_MS;
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;
  const end = lastDay + (6 - ((new Date(lastDay).getUTCDay() + 6) % 7)) * DAY_MS;
  const dates: string[] = [];
  for (let t = start; t <= end; t += DAY_MS) dates.push(iso(t));
  return dates;
}

/** The months shown for a span around the anchor's month, oldest first. */
export function monthsFor(anchor: string, span: MonthSpan): string[] {
  const month = anchor.slice(0, 7);
  if (span === "next") return [month, shiftMonth(month, 1)];
  if (span === "last") return [shiftMonth(month, -1), month];
  return [month];
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}
