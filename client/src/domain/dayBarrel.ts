/**
 * The Your day barrel on Today (owner, 1 Dec 2026): three rolling columns,
 * Week · Day · Bookings, then a Day | Week | Month view under them. Any day
 * can be picked; everything rolls back to today and Day after 4 seconds.
 * Read only: nothing here changes data.
 */
import { buildCalendar } from "./calendarModel";
import { FREE_GAP_MINUTES } from "./todayPlan";
import { shiftDays, weekdayOf } from "./time";
import type { Task, Workspace } from "./types";

/** How far the barrel reaches back and forward from today. */
export const BARREL_BACK_DAYS = 28;
export const BARREL_AHEAD_DAYS = 83;

export interface BarrelItem {
  taskId: string;
  start: number;
  end: number;
  title: string;
  done: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** 0 = Monday … 6 = Sunday. */
export function mondayIndex(date: string): number {
  return (weekdayOf(date) + 6) % 7;
}

export function mondayOf(date: string): string {
  return shiftDays(date, -mondayIndex(date));
}

const dayNum = (date: string) => Number(date.slice(8, 10));
const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];

/** "Tue 1" */
export function shortDay(date: string): string {
  return `${WEEKDAYS[mondayIndex(date)]} ${dayNum(date)}`;
}

/** "Tue 1 Dec" */
export function dayTitle(date: string): string {
  return `${shortDay(date)} ${monthName(date)}`;
}

/** "This week", or the Monday as "8 Dec". */
export function weekLabel(monday: string, today: string): string {
  return monday === mondayOf(today) ? "This week" : `${dayNum(monday)} ${monthName(monday)}`;
}

/** Every date the barrel can show, oldest first. */
export function barrelDates(today: string): string[] {
  const out: string[] = [];
  for (let i = -BARREL_BACK_DAYS; i <= BARREL_AHEAD_DAYS; i++) out.push(shiftDays(today, i));
  return out;
}

/** The Mondays of the weeks the barrel covers. */
export function barrelWeeks(dates: string[]): string[] {
  return [...new Set(dates.map(mondayOf))];
}

/** The seven dates of a date's week, Monday first. */
export function weekDates(date: string): string[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => shiftDays(monday, i));
}

/** The month grid for a date: whole weeks, Monday first, from the week of the 1st to the week of the last day. */
export function monthCells(date: string): string[] {
  const first = `${date.slice(0, 8)}01`;
  const next = shiftDays(first, 32);
  const last = shiftDays(`${next.slice(0, 8)}01`, -1);
  const out: string[] = [];
  for (let d = mondayOf(first); d <= last || mondayIndex(d) !== 0; d = shiftDays(d, 1)) out.push(d);
  return out;
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/** "December 2026" */
export function monthTitle(date: string): string {
  const full = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${full[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/**
 * Booked items for each date other than today (today comes from the same
 * snapshot as the widget). Only booked, timed work, as on the widget.
 */
export function barrelBookings(workspace: Workspace, tasks: Task[], today: string, dates: string[]): Map<string, BarrelItem[]> {
  const out = new Map<string, BarrelItem[]>();
  const days = buildCalendar(tasks, workspace.projects, dates, today, {});
  for (const day of days) {
    const items = day.timed
      .filter(i => i.start !== undefined && i.taskId && i.fixed !== false && (i.kind === "slot" || i.kind === "projected"))
      .filter(i => day.date < today || !i.done)
      .map(i => ({
        taskId: i.taskId!,
        start: i.start!,
        end: i.start! + Math.max(5, i.minutes ?? 30),
        title: i.title,
        done: !!i.done,
      }))
      .sort((a, b) => a.start - b.start);
    out.set(day.date, items);
  }
  return out;
}

/** Gaps of at least an hour between bookings, inside the day's window. */
export function freeGaps(items: { start: number; end: number }[], from: number, to: number): { start: number; minutes: number }[] {
  const out: { start: number; minutes: number }[] = [];
  let at = from;
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    if (item.start - at >= FREE_GAP_MINUTES && item.start > at) out.push({ start: at, minutes: Math.min(item.start, to) - at });
    at = Math.max(at, item.end);
    if (at >= to) break;
  }
  if (to - at >= FREE_GAP_MINUTES) out.push({ start: at, minutes: to - at });
  return out.filter(g => g.minutes >= FREE_GAP_MINUTES);
}

/** Booked minutes, overlaps counted once. */
export function bookedMinutes(items: { start: number; end: number }[]): number {
  let total = 0;
  let reach = -1;
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    const from = Math.max(item.start, reach);
    if (item.end > from) total += item.end - from;
    reach = Math.max(reach, item.end);
  }
  return total;
}

/** "3h 30" / "45m" / "free" */
export function bookedText(minutes: number): string {
  if (minutes <= 0) return "free";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}` : `${h}h`;
}

/** What + Add puts in capture for a free gap on that day. */
export function captureAtDayText(date: string, today: string, minute: number): string {
  const m = Math.min(23 * 60 + 55, Math.ceil(minute / 5) * 5);
  const h = Math.floor(m / 60);
  const hour = h % 12 === 0 ? 12 : h % 12;
  const time = `${hour}:${String(m % 60).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
  const when = date === today ? "today" : date === shiftDays(today, 1) ? "tomorrow" : `${dayNum(date)} ${monthName(date)} ${date.slice(0, 4)}`;
  return `${when} at ${time} `;
}
