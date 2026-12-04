import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { buildCalendar, dateRange } from "./calendarModel";
import {
  persistWeeks,
  readWeeks,
  setTaskDay,
  undatedTasks,
  upkeepDayText,
  weeksEntries,
  weeksTray,
  WEEKS_STORAGE_KEY,
} from "./calendarWeeks";
import { createTask } from "./engine";
import { parseQuickAdd } from "./quickParse";
import { emptyTaskSchedule } from "./time";
import { validateWorkspace } from "./transfer";
import type { Task, Workspace } from "./types";

const DAY = "2026-12-04"; // Friday
const MON = "2026-11-30";
const STAMP = "2026-12-04T10:00:00+10:30";

function task(title: string, schedule: Partial<Task["schedule"]> = {}, extra: Partial<Task> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Do it", actionConfirmed: true } as Partial<Task> & { title: string });
  return { ...t, ...extra, schedule: { ...emptyTaskSchedule(), ...schedule } };
}
const ws = (tasks: Task[]): Workspace => ({ ...emptyWorkspace(), tasks });
function entriesFor(tasks: Task[], date: string, weeks = 2) {
  const w = ws(tasks);
  const days = buildCalendar(tasks, [], dateRange(MON, 7 * weeks), DAY);
  const day = days.find(d => d.date === date)!;
  return weeksEntries(day, w, new Map(tasks.map(t => [t.id, t])), MON);
}

describe("Weeks: how many weeks", () => {
  it("defaults to 2 on a phone and 4 on a wider screen, and remembers a choice", () => {
    const store = new Map<string, string>();
    const read = (k: string) => store.get(k) ?? null;
    expect(readWeeks(true, read)).toBe(2);
    expect(readWeeks(false, read)).toBe(4);
    persistWeeks(3, (k, v) => store.set(k, v));
    expect(store.get(WEEKS_STORAGE_KEY)).toBe("3");
    expect(readWeeks(true, read)).toBe(3);
    store.set(WEEKS_STORAGE_KEY, "9");
    expect(readWeeks(true, read)).toBe(2);
    expect(readWeeks(true, () => { throw new Error("no storage"); })).toBe(2);
  });
});

describe("Weeks: a day's box", () => {
  it("lists bookings first by time (am/pm), then flexible work for the day", () => {
    const later = task("Dentist", { date: DAY, time: "16:30", minutes: 30, fixed: true });
    const early = task("Site meeting", { date: DAY, time: "09:00", minutes: 60, fixed: true });
    const flexible = task("Library card", { date: DAY });
    const list = entriesFor([later, flexible, early], DAY);
    expect(list.map(e => [e.time, e.title])).toEqual([
      ["9am", "Site meeting"],
      ["4:30pm", "Dentist"],
      [null, "Library card"],
    ]);
    expect(list.map(e => e.movable)).toEqual([false, false, true]);
  });
  it("is red only where bookings run into each other", () => {
    const a = task("Quote", { date: DAY, time: "09:00", minutes: 90, fixed: true });
    const b = task("Call", { date: DAY, time: "10:00", minutes: 30, fixed: true });
    const c = task("Lunch", { date: DAY, time: "12:00", minutes: 30, fixed: true });
    const list = entriesFor([a, b, c], DAY);
    expect(list.map(e => [e.title, e.clash])).toEqual([["Quote", true], ["Call", true], ["Lunch", false]]);
  });
  it("shows a flexible window once, on its first day in view", () => {
    const win = task("Gutter quote", { flexibleWindow: { startDate: "2026-12-07", endDate: "2026-12-11" } as Task["schedule"]["flexibleWindow"] });
    expect(entriesFor([win], "2026-12-07").map(e => e.title)).toEqual(["Gutter quote"]);
    expect(entriesFor([win], "2026-12-08")).toEqual([]);
  });
});

describe("Weeks: the tray", () => {
  it("holds open flexible work with no day, and never booked, dated, window, repeating or done work", () => {
    const loose = task("Sort the shed");
    const dated = task("Dated", { date: DAY });
    const booked = task("Booked", { date: DAY, time: "09:00", fixed: true });
    const done = task("Done", {}, { state: "done" });
    const list = undatedTasks([loose, dated, booked, done]).map(t => t.title);
    expect(list).toEqual(["Sort the shed"]);
    expect(weeksTray(ws([loose, dated]), DAY).map(t => t.title)).toEqual(["Sort the shed"]);
  });
  it("giving a task a day keeps the workspace valid and drops its window", () => {
    const win = task("Gutter quote", { flexibleWindow: { startDate: "2026-12-07", endDate: "2026-12-11" } as Task["schedule"]["flexibleWindow"] });
    const moved = setTaskDay(win, "2026-12-09", STAMP, "Planned");
    expect(moved.schedule.date).toBe("2026-12-09");
    expect("flexibleWindow" in moved.schedule).toBe(false);
    expect(() => validateWorkspace(ws([moved]))).not.toThrow();
  });
  it("an upkeep drop's draft text is read as that day", () => {
    expect(upkeepDayText(DAY, DAY)).toBe("today");
    expect(upkeepDayText("2026-12-05", DAY)).toBe("tomorrow");
    const text = `Pool: Clean the filter ${upkeepDayText("2026-12-10", DAY)} `;
    const parsed = parseQuickAdd(text, DAY);
    expect(JSON.stringify(parsed)).toContain("2026-12-10");
  });
});

import { monthGridDates, monthsFor, readMonthSpan, shiftMonth } from "./calendarWeeks";
describe("Month: whole months in day boxes", () => {
  it("covers a month Monday to Sunday", () => {
    const dec = monthGridDates("2026-12");
    expect(dec[0]).toBe("2026-11-30");
    expect(dec[dec.length - 1]).toBe("2027-01-03");
    expect(dec.length % 7).toBe(0);
  });
  it("shows this, this & next, or last & this", () => {
    expect(monthsFor("2026-12-04", "this")).toEqual(["2026-12"]);
    expect(monthsFor("2026-12-04", "next")).toEqual(["2026-12", "2027-01"]);
    expect(monthsFor("2026-01-15", "last")).toEqual(["2025-12", "2026-01"]);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
  it("remembers the choice and up to 8 weeks", () => {
    expect(readMonthSpan(() => "next")).toBe("next");
    expect(readMonthSpan(() => "junk")).toBe("this");
    expect(readWeeks(true, () => "8")).toBe(8);
    expect(readWeeks(true, () => "9")).toBe(2);
  });
});
