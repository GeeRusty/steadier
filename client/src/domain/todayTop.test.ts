import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { createTask } from "./engine";
import { emptyTaskSchedule } from "./time";
import { todayPlan } from "./todayPlan";
import { poolTasks } from "./anchorPlanning";
import { actNowCount, actNowItems, freeNow, nextCandidates, placeHere, taskContext, tidyUpCount } from "./todayTop";
import type { Place, Task, Workspace } from "./types";

const DAY = "2026-12-02";
const MINUTE = 13 * 60 + 35;

function t(title: string, extra: Partial<Task> = {}): Task {
  const base = createTask({ title, state: "ready" } as Partial<Task> & { title: string });
  return { ...base, state: "ready", ...extra } as Task;
}
function booked(title: string, time: string, minutes = 60, extra: Partial<Task> = {}): Task {
  return t(title, { schedule: { ...emptyTaskSchedule(), date: DAY, time, minutes, fixed: true }, ...extra });
}
const bunnings: Place = { id: "pl-b", name: "Bunnings Mile End", address: "", lat: -34.93314, lng: 138.57543, radius: 150 };
const kingston: Place = { id: "pl-k", name: "Kingston", address: "", lat: -34.94, lng: 138.58, radius: 150 };
const atBunnings = { lat: -34.93314, lng: 138.57543 };

function ws(tasks: Task[], extra: Partial<Workspace> = {}): Workspace {
  return { ...emptyWorkspace(), tasks, places: [bunnings, kingston], ...extra } as Workspace;
}

describe("Today, about now", () => {
  it("lists only what can be done today, each with its reason", () => {
    const due = t("Rego renewal", { deadline: DAY });
    const here = t("Return the hose fitting", { placeId: bunnings.id });
    const later = t("Someday idea", { deadline: "2026-12-20" });
    const w = ws([due, here, later]);
    const plan = todayPlan(w, w.tasks, DAY, MINUTE);
    const items = actNowItems(w, w.tasks, plan, DAY, atBunnings);
    const byTitle = Object.fromEntries(items.map(i => [i.title, i.reason]));
    expect(byTitle["Rego renewal"]).toBe("Due today");
    expect(byTitle["Return the hose fitting"]).toBe("You're at Bunnings Mile End");
    expect(byTitle["Someday idea"]).toBeUndefined();
    // Away from the place, the place task isn't "now".
    expect(actNowItems(w, w.tasks, plan, DAY, null).map(i => i.title)).not.toContain("Return the hose fitting");
  });

  it("reaches zero when there's nothing to do today", () => {
    const w = ws([t("Plain task")]);
    expect(actNowItems(w, w.tasks, todayPlan(w, w.tasks, DAY, MINUTE), DAY, null)).toEqual([]);
  });

  it("gives the widget the same Today count as the page, reaching zero", () => {
    const w = ws([t("Rego renewal", { deadline: DAY }), t("Return the hose fitting", { placeId: bunnings.id })]);
    expect(actNowCount(w, w.tasks, DAY, MINUTE)).toBe(1);
    expect(actNowCount(w, w.tasks, DAY, MINUTE, atBunnings)).toBe(2);
    const quiet = ws([t("Plain task")]);
    expect(actNowCount(quiet, quiet.tasks, DAY, MINUTE)).toBe(0);
  });

  it("counts Tidy-up from the rest of Needs attention, not today's items", () => {
    expect(tidyUpCount({ review: 2, linkcheck: 1, weekly: 1, sort: 3, unplaced: 1, upkeep: 5, pastdue: 4, claude: 0 })).toBe(8);
  });

  it("offers up to three candidates with reasons, never a task already in Today, never ranked", () => {
    const next = booked("Site meeting", "15:00");
    const quick = t("Order timber", { estimate: 30 });
    const tooLong = t("Paint the fence", { estimate: 300 });
    const dueToday = t("Rego renewal", { deadline: DAY, estimate: 15 });
    const nearby = t("Pick up chair", { placeId: kingston.id });
    const w = ws([next, quick, tooLong, dueToday, nearby]);
    const plan = todayPlan(w, w.tasks, DAY, MINUTE);
    const act = actNowItems(w, w.tasks, plan, DAY, atBunnings);
    const exclude = new Set(act.map(i => i.taskId!).filter(Boolean));
    const out = nextCandidates({
      plan,
      pool: poolTasks(w.tasks, DAY, MINUTE),
      places: w.places!,
      here: atBunnings,
      minute: MINUTE,
      dayEnd: 18 * 60,
      exclude,
    });
    expect(out.length).toBeLessThanOrEqual(3);
    const reasons = Object.fromEntries(out.map(c => [c.task.title, c.reason]));
    expect(reasons["Site meeting"]).toMatch(/^Booked next, 3(:00)? ?pm$/);
    expect(reasons["Pick up chair"]).toMatch(/^Near Kingston, /);
    expect(reasons["Order timber"]).toMatch(/^Fits your 1h 25m free before 3(:00)? ?pm$/);
    expect(reasons["Paint the fence"]).toBeUndefined();
    // In Today already, so never offered again.
    expect(reasons["Rego renewal"]).toBeUndefined();
  });

  it("knows which saved place you're at", () => {
    expect(placeHere([bunnings, kingston], atBunnings)?.id).toBe(bunnings.id);
    expect(placeHere([bunnings], { lat: -35.5, lng: 138.6 })).toBeNull();
  });

  it("gives a Pool task only the context tags that apply, never 'No place' or 'No Imperative'", () => {
    const fits = t("Get screws", { estimate: 20, placeId: bunnings.id });
    const bare = t("Think about it", { estimate: 0 });
    const w = ws([booked("Site meeting", "15:00"), fits, bare]);
    const free = freeNow(todayPlan(w, w.tasks, DAY, MINUTE), MINUTE, 18 * 60);
    expect(free.minutes).toBe(85);
    const ctx = taskContext(fits, w, free, { lat: -34.94, lng: 138.58 });
    expect(ctx.tags.map(tag => tag.text)).toEqual([
      expect.stringMatching(/^About 20m · fits your 1h 25m free before 3(:00)? ?pm$/),
      expect.stringMatching(/^Bunnings Mile End · .+/),
    ]);
    expect(ctx.green).toBe(false);
    const none = taskContext(bare, w, free, null);
    expect(none.tags).toEqual([]);
    expect(taskContext(t("Big job", { estimate: 120 }), w, free, null).tags[0].text).toContain("more than your 1h 25m free");
  });
});
