import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { createTask } from "./engine";
import { emptyTaskSchedule } from "./time";
import { poolTasks } from "./anchorPlanning";
import { todayPlan } from "./todayPlan";
import { applyBooking, bookingOverlaps, bookProblem, dayProblem, defaultLength, overlapText } from "./bookTime";
import type { Task, Workspace } from "./types";

const DAY = "2026-12-10";
const STAMP = "2026-12-10T10:00:00+10:30";
const at = (h: number, m = 0) => h * 60 + m;

function task(title: string, extra: Partial<Task> = {}, schedule: Partial<Task["schedule"]> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Do it", actionConfirmed: true } as Partial<Task> & { title: string });
  return { ...t, ...extra, schedule: { ...emptyTaskSchedule(), ...schedule } };
}
const ws = (tasks: Task[]): Workspace => ({ ...emptyWorkspace(), tasks, planning: { dayStart: "08:00", dayEnd: "20:00", bufferMinutes: 10 } } as Workspace);

describe("Book a time", () => {
  it("starts Length from the task's length, else its estimate, else 30 minutes", () => {
    expect(defaultLength(task("a", {}, { minutes: 45 }))).toBe(45);
    expect(defaultLength(task("b", { estimate: 20 }))).toBe(20);
    expect(defaultLength(task("c", { estimate: 0 }))).toBe(30);
  });

  it("needs a Start for Book it, and refuses a time or day that has passed", () => {
    expect(bookProblem({ date: DAY, time: null, minutes: 30, fixed: true }, DAY, at(10))).toMatch(/start time/);
    expect(bookProblem({ date: DAY, time: "09:30", minutes: 30, fixed: true }, DAY, at(10))).toBe("That time has passed.");
    expect(bookProblem({ date: "2026-12-09", time: "11:00", minutes: 30, fixed: true }, DAY, at(10))).toBe("That day has passed.");
    expect(bookProblem({ date: DAY, time: "16:30", minutes: 30, fixed: true }, DAY, at(10))).toBeNull();
    expect(bookProblem({ date: "2026-12-11", time: "08:00", minutes: 30, fixed: true }, DAY, at(10))).toBeNull();
    expect(dayProblem("2026-12-09", DAY)).toBe("That day has passed.");
    expect(dayProblem(DAY, DAY)).toBeNull();
  });

  it("a booking takes the task out of the Pool and puts it on that day's agenda", () => {
    const t = task("Ring the plumber", { estimate: 15 });
    expect(poolTasks([t], DAY, at(10)).map(x => x.id)).toEqual([t.id]);
    const booked = applyBooking(t, { date: DAY, time: "16:30", minutes: 15, fixed: true }, STAMP);
    expect(booked.schedule).toMatchObject({ date: DAY, time: "16:30", minutes: 15, fixed: true });
    expect(booked.history.at(-1)?.text).toMatch(/Booked 2026-12-10 16:30/);
    expect(poolTasks([booked], DAY, at(10))).toEqual([]);
    const plan = todayPlan(ws([booked]), [booked], DAY, at(10));
    expect(plan.agenda.some(e => e.kind === "item" && e.row.task.id === t.id)).toBe(true);
  });

  it("Just the day dates it with no time: Any time on that day (and gone from the Pool for a later day)", () => {
    const t = task("Sort the shed", {}, { time: "09:00", fixed: true, minutes: 60 });
    const today = applyBooking(t, { date: DAY, time: null, minutes: 60, fixed: true }, STAMP);
    expect(today.schedule).toMatchObject({ date: DAY, time: null, fixed: false });
    expect(todayPlan(ws([today]), [today], DAY, at(10)).anyTime.map(r => r.task.id)).toEqual([t.id]);
    const later = applyBooking(t, { date: "2026-12-12", time: null, minutes: 60, fixed: false }, STAMP);
    expect(poolTasks([later], DAY, at(10))).toEqual([]);
  });

  it("a repeating task moves only this one", () => {
    const t = task("Bins out", {}, {
      date: DAY,
      repeat: { frequency: "weekly", interval: 1, weekdays: [], monthDay: null, until: null, count: null } as never,
      repeatAnchorDate: DAY,
      repeatOccurrenceDate: DAY,
    });
    const booked = applyBooking(t, { date: "2026-12-11", time: "18:00", minutes: 10, fixed: true }, STAMP);
    expect(booked.schedule.repeat).toEqual(t.schedule.repeat);
    expect(booked.schedule.date).toBe("2026-12-11");
    expect(booked.schedule.repeatAnchorDate).toBe(DAY);
  });

  it("names overlaps: grey for flexible items, red only when the other item is booked", () => {
    const fixedJob = task("Di's job", {}, { date: DAY, time: "16:00", fixed: true, minutes: 60 });
    // A deadline with a time is on the day's timeline but is not a booking: grey.
    const loose = task("Read report", { deadline: DAY }, { deadlineTime: "17:30" });
    const w = ws([fixedJob, loose]);
    const both = bookingOverlaps(w, "new", DAY, "16:45", 60);
    expect(both.map(o => [o.title, o.fixed])).toEqual([["Di's job", true], ["Read report", false]]);
    expect(overlapText(both)).toBe("Overlaps 4 pm Di's job and 1 more");
    const greyOnly = bookingOverlaps(w, "new", DAY, "17:20", 20);
    // Only the 5:30 pm deadline: grey.
    expect(greyOnly.map(o => o.fixed)).toEqual([false]);
    expect(bookingOverlaps(w, "new", DAY, "18:00", 30)).toEqual([]);
  });
});
