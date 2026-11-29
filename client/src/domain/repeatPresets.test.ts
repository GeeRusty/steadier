import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./quickParse";
import { describeRepeat, emptyRepeat, nextOccurrence, presetOf, REPEAT_PRESETS, ruleForPreset } from "./time";

describe("Repeat menu choices", () => {
  it("every choice round-trips to itself", () => {
    for (const p of REPEAT_PRESETS) {
      if (p.id === "custom") continue;
      expect(presetOf(ruleForPreset(p.id, null))).toBe(p.id);
    }
  });

  it("fortnightly is weekly every 2 and reads as a fortnight", () => {
    const r = ruleForPreset("fortnightly", null);
    expect(r).toMatchObject({ freq: "weekly", interval: 2 });
    expect(describeRepeat(r)).toBe("Every fortnight");
    expect(describeRepeat({ ...r, weekdays: [1] })).toBe("Every fortnight on Mon");
    expect(nextOccurrence(r, "2026-11-30", "2026-11-30")).toBe("2026-12-14");
  });

  it("quarterly and 6 monthly step by months", () => {
    expect(nextOccurrence(ruleForPreset("quarterly", null), "2026-11-30", "2026-11-30")).toBe("2027-02-28");
    expect(nextOccurrence(ruleForPreset("6months", null), "2026-11-15", "2026-11-15")).toBe("2027-05-15");
  });

  it("keeps the end date, count, days and day of month across a change", () => {
    const weekly = { ...emptyRepeat("weekly"), weekdays: [2, 4], until: "2027-06-30", count: 10 };
    expect(ruleForPreset("fortnightly", weekly)).toMatchObject({ interval: 2, weekdays: [2, 4], until: "2027-06-30", count: 10 });
    const monthly = { ...emptyRepeat("monthly"), nthWeekday: { n: 2, weekday: 2 } };
    expect(ruleForPreset("quarterly", monthly).nthWeekday).toEqual({ n: 2, weekday: 2 });
    expect(ruleForPreset("weekly", ruleForPreset("weekdays", null)).weekdays).toEqual([]);
  });

  it("anything else shows as Custom", () => {
    expect(presetOf({ ...emptyRepeat("weekly"), interval: 3 })).toBe("custom");
    expect(presetOf({ ...emptyRepeat("daily"), interval: 2 })).toBe("custom");
    expect(ruleForPreset("custom", { ...emptyRepeat("after"), interval: 10 })).toMatchObject({ freq: "daily", interval: 10 });
  });

  it("quick add understands quarterly", () => {
    expect(parseQuickAdd("check smoke alarms quarterly", "2026-11-29").repeat).toMatchObject({ freq: "monthly", interval: 3 });
    expect(parseQuickAdd("pay rates every quarter", "2026-11-29").repeat).toMatchObject({ freq: "monthly", interval: 3 });
  });
});

import { nextObligationDueDate } from "./obligations";
import type { Obligation } from "./types";

describe("Bill cadences", () => {
  const bill = (cadence: Obligation["cadence"], dueDate = "2026-12-03") =>
    ({ cadence, dueDate, cadenceAnchorDate: dueDate }) as Obligation;
  it("fortnightly and every 6 months step correctly", () => {
    expect(nextObligationDueDate(bill("fortnightly"))).toBe("2026-12-17");
    expect(nextObligationDueDate(bill("half-yearly"))).toBe("2027-06-03");
  });
});
