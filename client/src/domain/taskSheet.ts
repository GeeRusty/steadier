/**
 * The one task sheet (4 Dec 2026): every tap on a task opens the same sheet,
 * and what you see is what you edit. These are its plain rules.
 */
import { repeatRuleOf, skipOccurrence } from "./engine";
import { friendlyDate } from "./quickParse";
import { formatTime, minutesToTime, shiftDays, slotMinutes, timeToMinutes } from "./time";
import { todayPlan } from "./todayPlan";
import type { Task, Workspace } from "./types";

const line = (stamp: string, text: string) => ({ at: stamp, text });

function touch(task: Task, stamp: string, text: string): Task {
  return { ...task, updatedAt: stamp, history: [...task.history, line(stamp, text)].slice(-1000) };
}

/** The When line: "Today · 2:00 – 3:30 pm", "Tomorrow", "Due Fri 6 Dec", or "No date". */
export function whenLine(task: Task, today: string): string {
  const s = task.schedule;
  const date = s.date ?? s.repeatOccurrenceDate ?? s.repeatAnchorDate ?? null;
  if (s.flexibleWindow) return `Any day ${friendlyDate(s.flexibleWindow.startDate, today)} to ${friendlyDate(s.flexibleWindow.endDate, today)}`;
  const parts: string[] = [];
  if (date) {
    let when = friendlyDate(date, today);
    if (s.time) {
      const start = timeToMinutes(s.time);
      const minutes = s.minutes && s.minutes > 0 ? s.minutes : 0;
      when += minutes ? ` · ${formatTime(s.time)} – ${formatTime(minutesToTime(start + minutes))}` : ` · ${formatTime(s.time)}`;
    }
    parts.push(when);
  }
  if (task.deadline) {
    parts.push(`${date ? "due" : "Due"} ${friendlyDate(task.deadline, today)}${s.deadlineTime ? ` ${formatTime(s.deadlineTime)}` : ""}`);
  }
  return parts.length ? parts.join(" · ") : "No date";
}

/** Past its time: a past day or deadline, or a booking today that has ended without being done. */
export function isOverdue(task: Task, today: string, minute: number): boolean {
  if (task.state === "done" || task.droppedAt) return false;
  const s = task.schedule;
  if (task.deadline && task.deadline < today) return true;
  if (s.date && s.date < today && !repeatRuleOf(task)) return true;
  if (task.deadline === today && s.deadlineTime && timeToMinutes(s.deadlineTime) <= minute) return true;
  if (s.date === today && s.time && s.fixed) {
    const end = timeToMinutes(s.time) + (s.minutes && s.minutes > 0 ? s.minutes : slotMinutes(task));
    if (end <= minute) return true;
  }
  return false;
}

export interface SheetClash {
  /** Minute of the day it runs into. */
  at: number;
  /** What it runs into: a booking's title, or "its deadline". */
  what: string;
}

/**
 * The red rule: "overdue" shows (in red) only when the task is past its time
 * AND doing it now would run into something fixed today: the next booking,
 * or a deadline with a time. Otherwise the sheet shows the plain time.
 */
export function overdueClash(workspace: Workspace, task: Task, today: string, minute: number): SheetClash | null {
  if (!isOverdue(task, today, minute)) return null;
  const finish = minute + slotMinutes(task);
  const plan = todayPlan(workspace, workspace.tasks, today, minute);
  let best: SheetClash | null = null;
  for (const entry of plan.agenda) {
    if (entry.kind !== "item" || !entry.fixed || entry.done) continue;
    const start = entry.row.start;
    if (start === null || entry.row.task.id === task.id) continue;
    if (start >= minute && start < finish && (!best || start < best.at)) best = { at: start, what: entry.row.task.title };
  }
  for (const other of workspace.tasks) {
    if (other.state === "done" || other.deadline !== today || !other.schedule.deadlineTime) continue;
    const at = timeToMinutes(other.schedule.deadlineTime);
    if (at >= minute && at < finish && (!best || at < best.at))
      best = { at, what: other.id === task.id ? "its deadline" : `${other.title} (due)` };
  }
  return best;
}

/** "Runs into Dentist at 4:30 pm". */
export function clashText(clash: SheetClash): string {
  return `Runs into ${clash.what} at ${formatTime(minutesToTime(clash.at))}`;
}

/** Change the day and/or clock time from the When line. A time books it; no date clears both. */
export function setSheetWhen(task: Task, when: { date: string | null; time?: string | null }, stamp: string): Task {
  const { flexibleWindow: _window, ...s } = task.schedule;
  const time = when.date === null ? null : when.time !== undefined ? when.time : s.time;
  const next = touch(task, stamp, when.date ? `When set to ${when.date}${time ? ` ${time}` : ""} on the task sheet.` : "Date cleared on the task sheet.");
  return {
    ...next,
    schedule: {
      ...s,
      date: when.date,
      time,
      fixed: time ? true : when.date === null ? false : s.fixed && !!s.time,
      minutes: time ? s.minutes ?? (task.estimate > 0 ? task.estimate : 30) : s.minutes,
      missedHandled: null,
    },
  };
}

/** Skip only this occurrence of a repeating task. Null when there is nothing left to skip. */
export function skipThisOne(task: Task, today: string): { task: Task; message: string } | null {
  if (!repeatRuleOf(task) || task.state === "done" || task.droppedAt) return null;
  const s = task.schedule;
  const shown = s.date ?? s.flexibleWindow?.startDate ?? s.repeatOccurrenceDate ?? task.deadline ?? task.startDate ?? null;
  // Count on from a date still ahead, so "N days after done" never lands before it.
  const next = skipOccurrence(task, shown && shown > today ? shown : today);
  if (!next) return null;
  const n = next.schedule;
  // The last one of a series keeps its old occurrence date and loses its day.
  const ended = n.repeatOccurrenceDate === n.skipped[n.skipped.length - 1];
  const what = shown ? `Skipped ${friendlyDate(shown, today)}` : "Skipped this one";
  return {
    task: next,
    message: ended || !n.repeatOccurrenceDate ? `${what} · that was the last one` : `${what} · next is ${friendlyDate(n.repeatOccurrenceDate, today)}`,
  };
}

/** The button's words: "Not this week" only when it comes round once a week. Null = no button. */
export function skipLabel(task: Task, today: string): string | null {
  const rule = repeatRuleOf(task);
  if (!rule || !skipThisOne(task, today)) return null;
  return rule.freq === "weekly" && rule.interval <= 1 && rule.weekdays.length <= 1 ? "Not this week" : "Not this time";
}

/** The quick day choices under the When line. */
export function quickDays(today: string): { label: string; date: string | null }[] {
  const [y, m, d] = today.split("-").map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
  return [
    { label: "Today", date: today },
    { label: "Tomorrow", date: shiftDays(today, 1) },
    { label: "Next week", date: shiftDays(today, 7 - weekday) },
    { label: "No date", date: null },
  ];
}

/** Reminder choices (minutes before the booked time). */
export const REMINDER_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: "At the time" },
  { minutes: 10, label: "10 min before" },
  { minutes: 30, label: "30 min before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
];

export function hasReminder(task: Task, minutes: number): boolean {
  return task.schedule.reminders.some(r => r.anchor === "slot" && r.minutesBefore === minutes);
}

export function toggleReminder(task: Task, minutes: number, stamp: string): Task {
  const on = hasReminder(task, minutes);
  const reminders = on
    ? task.schedule.reminders.filter(r => !(r.anchor === "slot" && r.minutesBefore === minutes))
    : [...task.schedule.reminders, { id: `rem-${stamp.replace(/\D/g, "")}-${minutes}`, minutesBefore: minutes, anchor: "slot" as const }];
  const label = REMINDER_CHOICES.find(c => c.minutes === minutes)?.label ?? `${minutes} min before`;
  return { ...touch(task, stamp, `Reminder ${on ? "removed" : "added"}: ${label.toLowerCase()}.`), schedule: { ...task.schedule, reminders } };
}

/** Short value under Reminder in the bottom bar. */
export function reminderSummary(task: Task): string {
  const n = task.schedule.reminders.length;
  if (!n) return "";
  if (n > 1) return `${n} set`;
  const r = task.schedule.reminders[0];
  return REMINDER_CHOICES.find(c => c.minutes === r.minutesBefore)?.label ?? `${minutesToTime(r.minutesBefore)} before`;
}

/** Link or unlink one Imperative (the owner's own link). */
export function toggleImperative(task: Task, imperativeId: string, title: string, stamp: string): Task {
  const ids = task.compass.imperativesSuggested ? [] : task.compass.imperativeIds;
  const on = ids.includes(imperativeId);
  const imperativeIds = on ? ids.filter(id => id !== imperativeId) : [...ids, imperativeId];
  return {
    ...touch(task, stamp, on ? `Unlinked from Imperative “${title}” on the task sheet.` : `Linked to Imperative “${title}” on the task sheet.`),
    compass: { ...task.compass, imperativeIds, imperativesSuggested: false },
  };
}

/** Move one item in a list from one position to another. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}

/**
 * Put a task's subtasks in a new order. Subtasks are listed in workspace
 * order, so only the slots they already hold are refilled; nothing else moves.
 */
export function reorderChildren(tasks: Task[], parentId: string, orderedIds: string[]): Task[] {
  const slots: number[] = [];
  tasks.forEach((t, i) => {
    if (t.parent?.id === parentId) slots.push(i);
  });
  if (slots.length !== orderedIds.length) return tasks;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const next = tasks.slice();
  for (let k = 0; k < slots.length; k++) {
    const t = byId.get(orderedIds[k]);
    if (!t || t.parent?.id !== parentId) return tasks;
    next[slots[k]] = t;
  }
  return next;
}

/** Add a checklist step. */
export function addStep(task: Task, text: string, stamp: string, id: string): Task {
  const clean = text.trim().slice(0, 500);
  if (!clean) return task;
  return { ...touch(task, stamp, "Step added on the task sheet."), checklist: [...task.checklist, { id, text: clean, done: false }] };
}

export function setSteps(task: Task, checklist: Task["checklist"], stamp: string, text: string): Task {
  return { ...touch(task, stamp, text), checklist };
}
