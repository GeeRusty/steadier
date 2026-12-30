/**
 * Calendar's + (owner-approved 2026-12-30): Task, Event or Block. An event is
 * a booked task, never a second kind of record.
 */
import { createTask } from "./engine";
import { settleCardState } from "./taskCard";
import { emptyTaskSchedule, minutesToTime, timeToMinutes } from "./time";
import type { Task } from "./types";

export type AddKind = "task" | "event" | "block";

/** What was already put in, carried when the choice changes. Null = not chosen yet. */
export interface AddCarry {
  title: string;
  date: string | null;
  time: string | null;
  minutes: number | null;
}

/** Day, start and length to open Event and Block with. No time yet = the next quarter hour. */
export function addStart(carry: AddCarry, today: string, minute: number): { date: string; start: number; minutes: number } {
  const next = Math.min(23 * 60, Math.ceil(minute / 15) * 15);
  return {
    date: carry.date ?? today,
    start: carry.time ? timeToMinutes(carry.time) : next,
    minutes: carry.minutes && carry.minutes >= 5 ? carry.minutes : 60,
  };
}

/** Minutes from start to end; an earlier end runs past midnight. 0 when they're the same. */
export function lengthBetween(start: string, end: string): number {
  const d = timeToMinutes(end) - timeToMinutes(start);
  return d < 0 ? d + 1440 : d;
}

/** What the form holds, keeping a day or time nobody chose as "not chosen". */
export function carryFrom(before: AddCarry, opened: { date: string; start: number; minutes: number }, now: { title: string; date: string; start: string; end: string }): AddCarry {
  const minutes = lengthBetween(now.start, now.end) || 60;
  const timeTouched = now.start !== minutesToTime(opened.start) || minutes !== opened.minutes;
  return {
    title: now.title,
    date: now.date !== opened.date || timeTouched ? now.date : before.date,
    time: timeTouched ? now.start : before.time,
    minutes: timeTouched ? minutes : before.minutes,
  };
}

/** An event: a task booked at its time. Null when the name or times don't work. */
export function eventTask(name: string, date: string, start: string, end: string): Task | null {
  const title = name.trim();
  const minutes = lengthBetween(start, end);
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || minutes < 5) return null;
  const task = createTask({
    title,
    estimate: minutes,
    schedule: { ...emptyTaskSchedule(), date, time: start, minutes, fixed: true },
  });
  return settleCardState({ ...task, actionConfirmed: true });
}
