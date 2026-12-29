import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { skipLabel, skipThisOne } from "./taskSheet";
import { emptyRepeat, emptyTaskSchedule, type RepeatRule, type TaskSchedule } from "./time";

const TODAY = "2026-12-30"; // Wednesday
const make = (rule: Partial<RepeatRule> & { freq: RepeatRule["freq"] }, schedule: Partial<TaskSchedule> = {}) =>
  createTask(
    { title: "Mow lawns", schedule: { ...emptyTaskSchedule(), date: "2027-01-02", ...schedule, repeat: { ...emptyRepeat(rule.freq), ...rule } } },
    TODAY
  );

describe("Not this week / Not this time", () => {
  it("skips only this one: same task, next week, nothing marked done", () => {
    const t = make({ freq: "weekly" });
    const r = skipThisOne(t, TODAY)!;
    expect(r.task.id).toBe(t.id);
    expect(r.task.schedule.date).toBe("2027-01-09");
    expect(r.task.schedule.skipped).toEqual(["2027-01-02"]);
    expect(r.task.schedule.completions).toEqual([]);
    expect(r.task.schedule.repeat).toEqual(t.schedule.repeat);
    expect(r.message).toMatch(/^Skipped Sat 2 Jan.* · next is Sat 9 Jan/);
  });

  it("says week only when it comes round once a week", () => {
    expect(skipLabel(make({ freq: "weekly" }), TODAY)).toBe("Not this week");
    expect(skipLabel(make({ freq: "weekly", weekdays: [1, 3, 6] }), TODAY)).toBe("Not this time");
    expect(skipLabel(make({ freq: "weekly", interval: 2 }), TODAY)).toBe("Not this time");
    expect(skipLabel(make({ freq: "monthly" }), TODAY)).toBe("Not this time");
    expect(skipLabel(createTask({ title: "Once" }, TODAY), TODAY)).toBeNull();
  });

  it("an after-done repeat never lands before the date it skips", () => {
    const r = skipThisOne(make({ freq: "after", interval: 2 }, { date: "2027-01-10" }), TODAY)!;
    expect(r.task.schedule.date).toBe("2027-01-12");
  });

  it("the last of a series says so, then has no button", () => {
    const r = skipThisOne(make({ freq: "weekly", until: "2027-01-05" }), TODAY)!;
    expect(r.message).toContain("that was the last one");
    expect(r.task.schedule.date).toBeNull();
    expect(skipLabel(r.task, TODAY)).toBeNull();
  });
});
