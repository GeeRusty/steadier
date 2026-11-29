import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { createTask } from "./engine";
import { emptyTaskSchedule } from "./time";
import type { Task, Workspace } from "./types";
import { widgetFrame, widgetSnapshot } from "./widget";

const DAY = "2026-11-12";
const NOW_MS = Date.parse("2026-11-12T10:00:00+10:30");
const at = (h: number, m = 0) => h * 60 + m;

function booked(title: string, time: string, minutes = 60, extra: Partial<Task> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Do it", actionConfirmed: true } as Partial<Task> & { title: string });
  return { ...t, schedule: { ...emptyTaskSchedule(), date: DAY, time, minutes, fixed: true }, ...extra };
}
const ws = (tasks: Task[], extra: Partial<Workspace> = {}): Workspace => ({ ...emptyWorkspace(), tasks, ...extra });
const site = { id: "pl", name: "Site", address: "", lat: -34.9, lng: 138.6, radius: 150, travelMinutes: 25 };
const focusOn = (task: Task, running = true) => ({
  taskId: task.id, remaining: 1800, duration: 3600, running, updatedAt: NOW_MS, step: "",
});

describe("widget: scheduled now is not confirmed now", () => {
  const a = booked("Gutter clean", "09:30", 90);
  const b = booked("Dentist", "14:30", 60, { placeId: "pl" } as Partial<Task>);

  it("a started booking without the focus timer is 'Scheduled now · not started'", () => {
    const w = ws([a, b], { places: [site] } as Partial<Workspace>);
    const f = widgetFrame(w, w.tasks, DAY, at(10), NOW_MS);
    expect(f.on.text).toBe("Scheduled now: Gutter clean");
    expect(f.on.chip).toEqual({ text: "not started", red: false });
    expect(f.cushion?.kind).toBe("unknown");
  });

  it("with the focus timer on it, says On with a likely finish and counts a cushion to leave by", () => {
    const w = ws([a, b], { places: [site], focus: focusOn(a) } as Partial<Workspace>);
    const f = widgetFrame(w, w.tasks, DAY, at(10), NOW_MS);
    expect(f.on.text).toBe("On: Gutter clean · likely 11am");
    expect(f.next?.text).toBe("Next: Dentist 2:30pm · leave by 2:05pm");
    expect(f.cushion).toMatchObject({ kind: "cushion", from: at(11), to: at(14, 5) });
  });

  it("a next place with no travel allowance is free, not cushion", () => {
    const w = ws([a, { ...b, placeId: undefined } as Task], { focus: focusOn(a) } as Partial<Workspace>);
    const f = widgetFrame(w, w.tasks, DAY, at(10), NOW_MS);
    expect(f.next?.text).toBe("Next: Dentist 2:30pm");
    expect(f.cushion).toMatchObject({ kind: "free", to: at(14, 30) });
  });

  it("an unmarked slip is named and blocks a claim on the next booking", () => {
    const early = booked("Quote", "08:00", 60);
    const w = ws([early, a, b], { places: [site] } as Partial<Workspace>);
    const f = widgetFrame(w, w.tasks, DAY, at(10), NOW_MS);
    expect(f.on.text).toContain("Quote");
    expect(f.on.chip?.text).toBe("slipped · not marked");
    expect(f.on.text).not.toContain("Gutter clean");
    expect(f.cushion?.kind).toBe("unknown");
  });

  it("nothing on now counts free time from now", () => {
    const w = ws([b], { places: [site] } as Partial<Workspace>);
    const f = widgetFrame(w, w.tasks, DAY, at(10), NOW_MS);
    expect(f.on.text).toBe("Nothing on now");
    expect(f.cushion).toMatchObject({ kind: "cushion", from: null, to: at(14, 5) });
  });

  it("times read with am/pm and lines carry no exclamation marks", () => {
    const w = ws([a, b], { places: [site], focus: focusOn(a) } as Partial<Workspace>);
    const snap = widgetSnapshot(w, w.tasks, DAY, at(10), new Date(NOW_MS));
    const text = JSON.stringify(snap.frames);
    expect(text).not.toContain("!");
    expect(text).toMatch(/am|pm/);
  });
});

describe("widget snapshot", () => {
  it("has frames at change points, blocks for the strip, and changes nothing", () => {
    const a = booked("Gutter clean", "09:30", 90);
    const b = booked("Dentist", "13:30", 60);
    const w = ws([a, b]);
    const before = JSON.stringify(w);
    const snap = widgetSnapshot(w, w.tasks, DAY, at(10), new Date(NOW_MS));
    expect(JSON.stringify(w)).toBe(before);
    expect(snap.blocks.map(x => x.start)).toEqual([at(9, 30), at(13, 30)]);
    expect(snap.frames[0].at).toBe(at(10));
    expect(snap.frames.map(f => f.at)).toContain(at(11));
    expect(snap.frames.map(f => f.at)).toContain(at(13, 30));
    // At 11am the unmarked block has slipped.
    const eleven = snap.frames.find(f => f.at === at(11))!;
    expect(eleven.on.chip?.text).toBe("slipped · not marked");
    expect(snap.stripFrom).toBeLessThanOrEqual(at(9));
    expect(snap.stripTo).toBeGreaterThanOrEqual(at(21));
  });
});

describe("widget rest of day", () => {
  it("lists every booking ahead today with time, length, place and next step, in order", () => {
    const a = booked("Gutter clean", "09:30", 90);
    const b = booked("Dentist", "14:30", 60, { placeId: "pl", nextAction: "Bring the form" } as Partial<Task>);
    const c = booked("Quote, Smith job", "16:00", 45);
    const done = booked("Ring council", "12:00", 30, { state: "done" } as Partial<Task>);
    const w = ws([c, done, b, a], { places: [site] } as Partial<Workspace>);
    const snap = widgetSnapshot(w, w.tasks, DAY, at(10), new Date(NOW_MS));
    expect(snap.rest.map(i => i.title)).toEqual(["Dentist", "Quote, Smith job"]);
    expect(snap.rest[0]).toMatchObject({ start: at(14, 30), end: at(15, 30), place: "at Site", detail: "Bring the form", leaveBy: at(14, 5) });
    expect(snap.rest[1]).toMatchObject({ start: at(16), end: at(16, 45), place: null, leaveBy: null });
  });
});

describe("widget barrel days", () => {
  it("today keeps finished jobs (ticked) and the next days follow with their bookings", () => {
    const done = { ...booked("Quote", "08:00", 30), state: "done" } as Task;
    const a = booked("Gutter clean", "11:00", 60);
    const tomorrow = booked("Dentist", "09:00", 30);
    tomorrow.schedule = { ...tomorrow.schedule, date: "2026-11-13" };
    const w = ws([done, a, tomorrow]);
    const snap = widgetSnapshot(w, w.tasks, DAY, at(10), new Date(NOW_MS), {
      glance: { attention: 2, review: "due" },
      weather: null,
    });
    expect(snap.version).toBe(2);
    expect(snap.days[0].label).toBe("Today");
    expect(snap.days[0].items.map(i => [i.title, i.done])).toEqual([
      ["Quote", true],
      ["Gutter clean", false],
    ]);
    expect(snap.days[0].items[1].taskId).toBe(a.id);
    expect(snap.days[1]).toMatchObject({ date: "2026-11-13", label: "Tomorrow" });
    expect(snap.days[1].items.map(i => i.title)).toEqual(["Dentist"]);
    expect(snap.days).toHaveLength(4);
    expect(snap.days[3].label).toBe("Sun 15 Nov");
    expect(snap.glance).toEqual({ attention: 2, review: "due" });
  });

  it("lines name the task they are about, so a tap can open it", () => {
    const a = booked("Gutter clean", "09:30", 90);
    const w = ws([a]);
    expect(widgetFrame(w, w.tasks, DAY, at(10), NOW_MS).on.taskId).toBe(a.id);
  });
});
