import { describe, expect, it } from "vitest";
import { MOBILE_QUICK_NAV_IDS, MOBILE_TABS } from "./mobileQuickNavigation";

describe("mobile quick navigation", () => {
  it("has three tabs: Today, Calendar, Projects (then +)", () => {
    expect(MOBILE_TABS.map(t => t.label)).toEqual(["Today", "Calendar", "Projects"]);
    expect(MOBILE_QUICK_NAV_IDS).toEqual(["attention", "calendar", "projects"]);
  });
});
