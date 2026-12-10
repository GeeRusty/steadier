/**
 * "Book a time" from the Pool and Next thing suggestions (owner, 10 Dec 2026).
 * The same rules as the full editor's When: a start time makes a booking,
 * Length defaults to the estimate (or 30 min), a repeating task moves only
 * this one. "Just the day" dates it with no clock time (Any time that day).
 */
import { rescheduleOccurrenceSchedule, formatTime, minutesToTime, timeToMinutes } from "./time";
import { todayPlan } from "./todayPlan";
import type { Task, Workspace } from "./types";

export interface BookChoice {
  date: string;
  /** "HH:MM", or null for Just the day. */
  time: string | null;
  /** Length in minutes (bookings only). */
  minutes: number;
  /** Booked on the calendar. */
  fixed: boolean;
}

/** Starting length: the task's own length, else its estimate, else 30 min. */
export function defaultLength(task: Task): number {
  const s = task.schedule.minutes;
  if (s && s > 0) return s;
  return task.estimate > 0 ? task.estimate : 30;
}

/** Why Book it cannot save yet, or null when it can. */
export function bookProblem(choice: BookChoice, today: string, minute: number): string | null {
  if (!choice.date) return "Pick a day.";
  if (!choice.time) return "Pick a start time, or use Just the day.";
  if (choice.date < today) return "That day has passed.";
  if (choice.date === today && timeToMinutes(choice.time) <= minute) return "That time has passed.";
  return null;
}

/** Why Just the day cannot save, or null. */
export function dayProblem(date: string, today: string): string | null {
  if (!date) return "Pick a day.";
  if (date < today) return "That day has passed.";
  return null;
}

/** Applies the booking (or Just the day) to the task. */
export function applyBooking(task: Task, choice: BookChoice, stamp: string): Task {
  const s = task.schedule;
  const { flexibleWindow: _window, ...rest } = s;
  const time = choice.time;
  let schedule = {
    ...rest,
    date: choice.date,
    time,
    fixed: time ? choice.fixed : false,
    minutes: time ? Math.max(1, Math.min(1440, choice.minutes)) : s.minutes,
    missedHandled: null,
  } as Task["schedule"];
  if (s.repeat) {
    // Move only this one, exactly as the full editor does.
    const instance = rescheduleOccurrenceSchedule(s, { date: choice.date, time }, task.deadline ?? task.startDate);
    schedule = {
      ...schedule,
      repeatAnchorDate: instance.repeatAnchorDate,
      repeatOccurrenceDate: instance.repeatOccurrenceDate,
      repeatTime: instance.repeatTime,
    };
  }
  const text = time
    ? `Booked ${choice.date} ${time} for ${schedule.minutes} min${choice.fixed ? "" : " (not on the calendar)"} from Today.`
    : `Set to ${choice.date}, any time, from Today.`;
  return { ...task, schedule, updatedAt: stamp, history: [...task.history, { at: stamp, text }].slice(-1000) };
}

export interface Overlap {
  title: string;
  /** Start, minutes after midnight. */
  at: number;
  /** The other item is booked (fixed): the red rule. */
  fixed: boolean;
}

/** Timed items that day the new slot would overlap, earliest first. */
export function bookingOverlaps(workspace: Workspace, taskId: string, date: string, time: string | null, minutes: number): Overlap[] {
  if (!time || !date) return [];
  const start = timeToMinutes(time);
  const end = start + Math.max(1, minutes);
  const plan = todayPlan(workspace, workspace.tasks, date, 0);
  const out: Overlap[] = [];
  for (const entry of plan.agenda) {
    if (entry.kind !== "item" || entry.done) continue;
    const row = entry.row;
    if (row.task.id === taskId || row.start === null) continue;
    const otherEnd = row.start + Math.max(1, entry.minutes);
    if (row.start < end && otherEnd > start) out.push({ title: row.task.title, at: row.start, fixed: entry.fixed });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** "Overlaps 4:00 pm Di's job" (+ "and 2 more"). */
export function overlapText(overlaps: Overlap[]): string {
  if (!overlaps.length) return "";
  const first = overlaps[0];
  const more = overlaps.length > 1 ? ` and ${overlaps.length - 1} more` : "";
  return `Overlaps ${formatTime(minutesToTime(first.at))} ${first.title}${more}`;
}
