import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { buildCalendar } from "./calendarModel";
import { bookedOutlines } from "./blocks";
import { dayList } from "./dayList";
import { emptyRepeat, emptyTaskSchedule } from "./time";
import type { Task, Workspace } from "./types";

const D = "2027-01-05";
const timed = (id: string, time: string, minutes: number, fixed: boolean, extra: Partial<Task> = {}): Task =>
  createTask({ id, title: id, schedule: { ...emptyTaskSchedule(), date: D, time, minutes, fixed }, ...extra });
const ws = (tasks: Task[]) => ({ version: 2, tasks, projects: [], focus: null, planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 } }) as unknown as Workspace;

describe("flexible tasks with a time", () => {
  it("sit at their time, apart from bookings", () => {
    const [day] = buildCalendar([timed("booked", "10:00", 60, true), timed("flex", "10:30", 30, false)], [], [D], D);
    expect(day.timed.map(i => i.title)).toEqual(["booked"]);
    expect(day.timed[0].lanes).toBe(1); // no "overlaps" on the booking
    expect(day.flexible).toMatchObject([{ title: "flex", start: 630, minutes: 30, fixed: false }]);
    expect(day.dateMarkers[0].label).toBe("Flexible · 10:30 am");
  });

  it("don't take free time on Today or count as a booked outline", () => {
    const w = ws([timed("flex", "10:00", 60, false)]);
    const list = dayList(w, w.tasks, D, D, 480);
    expect(list.ahead.filter(e => e.kind === "free")).toMatchObject([{ start: 480, end: 1080 }]);
    expect(list.ahead.filter(e => e.kind === "task")).toHaveLength(1);
    expect(bookedOutlines(w, D, w.tasks)).toEqual([]);
  });

  it("repeat at their time; ideas and dropped ones don't show", () => {
    const weekly = timed("weekly", "09:00", 30, false);
    weekly.schedule = { ...weekly.schedule, repeat: { ...emptyRepeat("daily") }, repeatAnchorDate: D, repeatOccurrenceDate: D, repeatTime: "09:00" };
    const next = buildCalendar([weekly], [], [D, "2027-01-06"], D)[1];
    expect(next.flexible).toMatchObject([{ title: "weekly", start: 540, later: true }]);
    const hidden = [timed("idea", "09:00", 30, false, { state: "someday" }), { ...timed("gone", "09:00", 30, false), droppedAt: "2027-01-01T09:00:00+10:30" }];
    expect(buildCalendar(hidden, [], [D], D)[0].flexible).toEqual([]);
  });
});
