import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { createTask } from "./engine";
import { emptyTaskSchedule, formatTime } from "./time";
import {
  addStep,
  clashText,
  hasReminder,
  isOverdue,
  moveItem,
  overdueClash,
  quickDays,
  reorderChildren,
  setSheetWhen,
  toggleImperative,
  toggleReminder,
  whenLine,
} from "./taskSheet";
import type { Task, Workspace } from "./types";

const DAY = "2026-12-04"; // a Friday
const STAMP = "2026-12-04T10:00:00+10:30";
const at = (h: number, m = 0) => h * 60 + m;

function task(title: string, extra: Partial<Task> = {}, schedule: Partial<Task["schedule"]> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Do it", actionConfirmed: true } as Partial<Task> & { title: string });
  return { ...t, ...extra, schedule: { ...emptyTaskSchedule(), ...schedule } };
}
const ws = (tasks: Task[]): Workspace => ({ ...emptyWorkspace(), tasks });

describe("task sheet: When line", () => {
  it("says the day and the booked time range in plain words", () => {
    expect(whenLine(task("A", {}, { date: DAY, time: "14:00", minutes: 90, fixed: true }), DAY)).toBe(`Today · ${formatTime("14:00")} – ${formatTime("15:30")}`);
  });
  it("says No date when there is none, and Due for a deadline only", () => {
    expect(whenLine(task("A"), DAY)).toBe("No date");
    expect(whenLine(task("A", { deadline: "2026-12-05" }), DAY)).toBe("Due Tomorrow");
  });
  it("offers Today, Tomorrow, next Monday and No date", () => {
    expect(quickDays(DAY)).toEqual([
      { label: "Today", date: DAY },
      { label: "Tomorrow", date: "2026-12-05" },
      { label: "Next week", date: "2026-12-07" },
      { label: "No date", date: null },
    ]);
  });
});

describe("task sheet: red only when overdue clashes with something fixed", () => {
  const late = task("Pick up the car", {}, { date: "2026-12-03", minutes: 60 });
  it("an overdue task with nothing fixed ahead shows no clash", () => {
    expect(isOverdue(late, DAY, at(16))).toBe(true);
    expect(overdueClash(ws([late]), late, DAY, at(16))).toBeNull();
  });
  it("an overdue task that would run into today's next booking clashes", () => {
    const dentist = task("Dentist", {}, { date: DAY, time: "16:30", minutes: 30, fixed: true });
    const clash = overdueClash(ws([late, dentist]), late, DAY, at(16));
    expect(clash).toEqual({ at: at(16, 30), what: "Dentist" });
    expect(clashText(clash!)).toBe(`Runs into Dentist at ${formatTime("16:30")}`);
  });
  it("a booking far enough ahead is not a clash", () => {
    const dentist = task("Dentist", {}, { date: DAY, time: "18:00", minutes: 30, fixed: true });
    expect(overdueClash(ws([late, dentist]), late, DAY, at(16))).toBeNull();
  });
  it("a task that isn't overdue never shows red", () => {
    const fine = task("Later", {}, { date: DAY, time: "17:00", minutes: 60, fixed: true });
    const dentist = task("Dentist", {}, { date: DAY, time: "17:30", minutes: 30, fixed: true });
    expect(overdueClash(ws([fine, dentist]), fine, DAY, at(16))).toBeNull();
  });
});

describe("task sheet: changes", () => {
  it("a time books it; No date clears day and time", () => {
    const t = task("A", { estimate: 45 });
    const booked = setSheetWhen(t, { date: DAY, time: "09:00" }, STAMP);
    expect(booked.schedule).toMatchObject({ date: DAY, time: "09:00", fixed: true, minutes: 45 });
    const cleared = setSheetWhen(booked, { date: null }, STAMP);
    expect(cleared.schedule).toMatchObject({ date: null, time: null, fixed: false });
  });
  it("reminders toggle on and off", () => {
    const t = task("A", {}, { date: DAY, time: "09:00", fixed: true });
    const on = toggleReminder(t, 10, STAMP);
    expect(hasReminder(on, 10)).toBe(true);
    expect(hasReminder(toggleReminder(on, 10, STAMP), 10)).toBe(false);
  });
  it("links and unlinks an Imperative as the owner's own link", () => {
    const t = task("A");
    const linked = toggleImperative({ ...t, compass: { ...t.compass, imperativeIds: ["x"], imperativesSuggested: true } }, "i1", "Health", STAMP);
    expect(linked.compass).toMatchObject({ imperativeIds: ["i1"], imperativesSuggested: false });
    expect(toggleImperative(linked, "i1", "Health", STAMP).compass.imperativeIds).toEqual([]);
  });
  it("adds a step and moves items", () => {
    const t = addStep(task("A"), "  Measure  ", STAMP, "s1");
    expect(t.checklist).toEqual([{ id: "s1", text: "Measure", done: false }]);
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  });
  it("reorders only a task's own subtasks, in the slots they already hold", () => {
    const parent = task("P");
    const other = task("Other");
    const a = task("a", { parent: { id: parent.id, suggested: false } });
    const b = task("b", { parent: { id: parent.id, suggested: false } });
    const list = [a, other, parent, b];
    const next = reorderChildren(list, parent.id, [b.id, a.id]);
    expect(next.map(t => t.title)).toEqual(["b", "Other", "P", "a"]);
    expect(reorderChildren(list, parent.id, [a.id])).toBe(list);
  });
});

import { validateWorkspace } from "./transfer";
describe("task sheet: every change keeps the workspace valid", () => {
  it("When, reminders, steps and Imperatives all pass validation", () => {
    const t = task("Site meeting", {}, { date: "2026-11-30", time: "10:15", minutes: null, fixed: true });
    const changes = [
      setSheetWhen(t, { date: "2026-12-05" }, STAMP),
      setSheetWhen(t, { date: DAY, time: "09:00" }, STAMP),
      setSheetWhen(t, { date: null }, STAMP),
      toggleReminder(t, 10, STAMP),
      addStep(t, "Ring Dave", STAMP, "s1"),
    ];
    for (const c of changes) {
      try { validateWorkspace(ws([c])); } catch (e) { throw new Error(`${JSON.stringify(c.schedule)} -> ${(e as Error).message}`); }
    }
  });
});
