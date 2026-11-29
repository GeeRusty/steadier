import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { drumEntries, nowIndex } from "./dayDrum";
import { createTask } from "./engine";
import { emptyTaskSchedule } from "./time";
import type { Task, Workspace } from "./types";
import { widgetSnapshot } from "./widget";

const DAY = "2026-11-12";
const NOW = new Date("2026-11-12T10:00:00+10:30");
const at = (h: number, m = 0) => h * 60 + m;
function booked(title: string, time: string, minutes = 60, date = DAY, extra: Partial<Task> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Do it", actionConfirmed: true } as Partial<Task> & { title: string });
  return { ...t, schedule: { ...emptyTaskSchedule(), date, time, minutes, fixed: true }, ...extra };
}
const ws = (tasks: Task[], extra: Partial<Workspace> = {}): Workspace => ({ ...emptyWorkspace(), tasks, ...extra });
const site = { id: "pl", name: "Site", address: "", lat: -34.9, lng: 138.6, radius: 150, travelMinutes: 25 };

describe("day drum", () => {
  it("done jobs above Now (ticked, faded), today ahead below, then the next days", () => {
    const done = { ...booked("Quote", "08:00", 30), state: "done" } as Task;
    const later = booked("Dentist", "14:30", 60, DAY, { placeId: "pl" } as Partial<Task>);
    const tomorrow = booked("Gutter", "09:00", 60, "2026-11-13");
    const w = ws([done, later, tomorrow], { places: [site] } as Partial<Workspace>);
    const entries = drumEntries(widgetSnapshot(w, w.tasks, DAY, at(10), NOW), at(10));
    const home = nowIndex(entries);
    expect(entries[0]).toMatchObject({ title: "Quote", ticked: true, faded: true });
    expect(entries[home].kind).toBe("now");
    // Nothing on now: Now says how much free time there is.
    expect(entries[home].title).toBe("Free 4h 5m");
    expect(entries[home + 1]).toMatchObject({ title: "Dentist", time: "2:30pm", taskId: later.id, leave: "leave in 4h 5m", leaveRed: false });
    expect(entries[home + 2]).toMatchObject({ kind: "heading", title: "Tomorrow", day: 1 });
    expect(entries[home + 3]).toMatchObject({ title: "Gutter", day: 1, taskId: tomorrow.id });
  });

  it("a started booking is 'Scheduled now', never 'On', and a slip is not faded", () => {
    const slipped = booked("Fix gate", "08:00", 60);
    const running = booked("Quote", "09:30", 90);
    const w = ws([slipped, running]);
    const entries = drumEntries(widgetSnapshot(w, w.tasks, DAY, at(10), NOW), at(10));
    const now = entries[nowIndex(entries)];
    expect(now.title).toContain("Fix gate");
    expect(now.chip?.text).toBe("slipped · not marked");
    expect(now.title).not.toMatch(/^On:/);
    expect(entries.find(e => e.title === "Quote")).toMatchObject({ faded: false });
  });

  it("leave in turns red only when there's no cushion left", () => {
    const first = booked("Quote", "10:30", 60);
    const away = booked("Dentist", "11:45", 30, DAY, { placeId: "pl" } as Partial<Task>);
    const w = ws([first, away], { places: [site] } as Partial<Workspace>);
    const entries = drumEntries(widgetSnapshot(w, w.tasks, DAY, at(10), NOW), at(10));
    // Leave by 11:20, but Quote runs to 11:30.
    expect(entries.find(e => e.title === "Dentist")).toMatchObject({ leave: "leave in 1h 20m", leaveRed: true });
  });
});
