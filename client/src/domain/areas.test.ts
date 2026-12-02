import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { emptyTaskCompass } from "./compass";
import { emptyTaskSchedule } from "./time";
import {
  addAsset,
  addLogEntry,
  addPlan,
  dueChip,
  editAsset,
  markSlot,
  newAsset,
  pausePlan,
  planStatus,
  removeAsset,
  resumePlan,
  slotAfter,
  upkeepDue,
  validateAssets,
} from "./assets";
import {
  called,
  checkBack,
  contactItems,
  jobsAt,
  missedSuggestions,
  noAnswer,
  offers,
  progressText,
  resumeSuggestions,
  upkeepBudget,
} from "./areas";
import { actNowCount, actNowItems } from "./todayTop";
import { todayPlan } from "./todayPlan";
import { validateWorkspace } from "./transfer";
import type { AssetLogEntry, AssetServicePlan, Task, Workspace } from "./types";

const AT = "2026-12-01T09:00:00+10:30";
const TODAY = "2026-12-01";

function base(): Workspace {
  return {
    version: 2,
    tasks: [],
    projects: [],
    focus: null,
    intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: AT, lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [],
    reviews: [],
    goals: [],
    places: [
      { id: "map-di", name: "11 Cygnet Ct", address: "", lat: -34.95, lng: 138.51, radius: 150 },
      { id: "map-shack", name: "Kingston shack", address: "", lat: -36.83, lng: 139.85, radius: 150 },
    ],
    people: [
      {
        id: "person-di",
        name: "Di",
        relationship: "Client",
        context: "",
        lastContactDate: null,
        nextContactDate: null,
        status: "active",
        createdAt: AT,
        updatedAt: AT,
      },
    ],
  };
}

function job(id: string, patch: Partial<AssetServicePlan>): AssetServicePlan {
  return {
    id,
    name: id,
    everyMonths: null,
    everyMeter: null,
    startDate: null,
    startReading: null,
    listTemplateId: null,
    taskId: null,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

function done(id: string, planId: string, date: string, patch: Partial<AssetLogEntry> = {}): AssetLogEntry {
  return {
    id,
    kind: "service",
    date,
    reading: null,
    cost: null,
    by: "",
    notes: "",
    conditionAfter: null,
    planId,
    taskId: null,
    createdAt: AT,
    updatedAt: AT,
    ...patch,
  };
}

/** Di's (client): carpets every 6 months from last done; windows quarterly on set dates. Both charged separately (To offer). */
function dis(w = base()): Workspace {
  w = addAsset(w, newAsset("site-di", "Di's", "place", AT, { mapPlaceId: "map-di", personId: "person-di" }));
  w = addAsset(w, newAsset("area-carpets", "Carpets", "area", AT, { placeId: "site-di" }));
  w = addAsset(w, newAsset("area-windows", "Windows", "area", AT, { placeId: "site-di" }));
  w = addPlan(w, "area-carpets", job("carpets", { name: "Steam clean carpets", every: { n: 6, unit: "months" }, startDate: "2026-06-12", minutes: 180, offered: true }));
  w = addPlan(
    w,
    "area-windows",
    job("windows", { name: "Inside and out", every: { n: 3, unit: "months" }, countsFrom: "set-dates", startDate: "2026-10-15", minutes: 120, offer: { leadDays: 28, callMinutes: 10 }, offered: true })
  );
  w = addLogEntry(w, "area-windows", done("win-oct", "windows", "2026-10-17"));
  return w;
}

/** Kingston shack (mine): kitchen every 6 weeks; deck every 2 weeks; exterior windows paused. */
function shack(w = base()): Workspace {
  w = addAsset(w, newAsset("site-shack", "Kingston shack", "place", AT, { mapPlaceId: "map-shack" }));
  w = addAsset(w, newAsset("area-kitchen", "Kitchen", "area", AT, { placeId: "site-shack" }));
  w = addAsset(w, newAsset("area-outside", "Outside", "area", AT, { placeId: "site-shack" }));
  w = addPlan(w, "area-kitchen", job("kitchen", { name: "Deep clean kitchen", every: { n: 6, unit: "weeks" }, minutes: 30 }));
  w = addLogEntry(w, "area-kitchen", done("kit-nov", "kitchen", "2026-11-03"));
  w = addPlan(w, "area-outside", job("deck", { name: "Sweep and hose deck", every: { n: 2, unit: "weeks" }, minutes: 15 }));
  w = addLogEntry(w, "area-outside", done("deck-nov", "deck", "2026-11-21"));
  w = addPlan(w, "area-outside", job("ext", { name: "Exterior windows", every: { n: 3, unit: "months" }, minutes: 60 }));
  w = addLogEntry(w, "area-outside", done("ext-mar", "ext", "2026-03-14"));
  w = pausePlan(w, "area-outside", "ext", "2026-05-01", "2026-09-01", AT);
  return w;
}

function area(w: Workspace, id: string) {
  return w.assets!.find(a => a.id === id)!;
}
function status(w: Workspace, areaId: string, planId: string, today = TODAY) {
  const a = area(w, areaId);
  return planStatus(a, a.plans.find(p => p.id === planId)!, today);
}

function task(patch: Partial<Task>): Task {
  return {
    ...createTask({ title: "Booked" }),
    id: "task-1",
    createdAt: AT,
    updatedAt: AT,
    completedAt: null,
    history: [],
    schedule: emptyTaskSchedule(),
    compass: emptyTaskCompass(),
    ...patch,
  };
}

describe("Floating jobs (count from when done)", () => {
  it("shows the cycle as time since done and a quiet fill", () => {
    const w = shack();
    const kitchen = jobsAt(w, area(w, "site-shack"), TODAY)[0].jobs[0];
    expect(kitchen.status.nextDate).toBe("2026-12-15");
    expect(kitchen.progressText).toBe("4 of 6 weeks");
    expect(kitchen.progress).toBeCloseTo(28 / 42);
    expect(kitchen.chip).toBeNull(); // 14 days out: no chip yet
    expect(kitchen.lastText).toBe("Last done 3 Nov (4 weeks ago)");
  });

  it("done early: next counts from the day it was done", () => {
    const w = addLogEntry(shack(), "area-kitchen", done("kit-early", "kitchen", "2026-12-01"));
    expect(status(w, "area-kitchen", "kitchen").nextDate).toBe("2027-01-12");
  });

  it("done late: next counts from the late day; lateness doesn't carry over", () => {
    const late = status(shack(), "area-kitchen", "kitchen", "2026-12-20");
    expect(late.state).toBe("overdue");
    const w = addLogEntry(shack(), "area-kitchen", done("kit-late", "kitchen", "2026-12-22"));
    expect(status(w, "area-kitchen", "kitchen", "2026-12-22").nextDate).toBe("2027-02-02");
  });

  it("chips are grey words: due in 3 days, due today, overdue 5 days", () => {
    const w = shack();
    const a = area(w, "area-kitchen");
    expect(dueChip(a, "2026-12-12")).toBe("due in 3 days");
    expect(dueChip(a, "2026-12-15")).toBe("due today");
    expect(dueChip(a, "2026-12-20")).toBe("overdue 5 days");
    expect(dueChip(a, "2026-12-01")).toBeNull();
  });

  it("months progress shows halves", () => {
    expect(progressText(170, { every: { n: 6, unit: "months" }, everyMonths: null } as AssetServicePlan)).toBe("5½ of 6 months");
  });
});

describe("Set dates (fixed)", () => {
  it("count every date from the first, so month ends never drift (31st)", () => {
    const every = { n: 1, unit: "months" as const };
    expect(slotAfter("2027-01-31", every, "2027-01-31")).toBe("2027-02-28");
    expect(slotAfter("2027-01-31", every, "2027-02-28")).toBe("2027-03-31");
    expect(slotAfter("2027-01-31", every, "2027-03-31")).toBe("2027-04-30");
    expect(slotAfter("2027-01-31", every, "2027-04-30")).toBe("2027-05-31");
  });

  it("29 Feb comes back in leap years and is 28 Feb in between", () => {
    const yearly = { n: 12, unit: "months" as const };
    expect(slotAfter("2028-02-29", yearly, "2028-02-29")).toBe("2029-02-28");
    expect(slotAfter("2028-02-29", yearly, "2031-02-28")).toBe("2032-02-29");
    const quarterly = { n: 3, unit: "months" as const };
    expect(slotAfter("2027-11-30", quarterly, "2027-11-30")).toBe("2028-02-29");
    expect(slotAfter("2027-11-30", quarterly, "2028-02-29")).toBe("2028-05-30");
  });

  it("a job on the 31st, logged month by month, stays on month ends", () => {
    let w = base();
    w = addAsset(w, newAsset("site", "Home", "place", AT));
    w = addAsset(w, newAsset("bins", "Bins", "area", AT, { placeId: "site" }));
    w = addPlan(w, "bins", job("wash", { name: "Wash bins", every: { n: 1, unit: "months" }, countsFrom: "set-dates", startDate: "2027-01-31" }));
    expect(status(w, "bins", "wash", "2027-01-20").nextDate).toBe("2027-01-31");
    w = addLogEntry(w, "bins", done("j", "wash", "2027-01-31"));
    expect(status(w, "bins", "wash", "2027-02-01").nextDate).toBe("2027-02-28");
    w = addLogEntry(w, "bins", done("f", "wash", "2027-02-27"));
    expect(status(w, "bins", "wash", "2027-03-01").nextDate).toBe("2027-03-31");
  });

  it("done late counts for its set date; the next date doesn't move", () => {
    let w = dis();
    expect(status(w, "area-windows", "windows").nextDate).toBe("2027-01-15");
    w = addLogEntry(w, "area-windows", done("win-late", "windows", "2027-02-02"));
    expect(area(w, "area-windows").logs.find(l => l.id === "win-late")!.slot).toBe("2027-01-15");
    expect(status(w, "area-windows", "windows", "2027-02-02").nextDate).toBe("2027-04-15");
  });

  it("a missed date is never closed on its own: it stays open, then is suggested once the next date's window opens", () => {
    const w = dis();
    expect(status(w, "area-windows", "windows", "2027-01-16").state).toBe("overdue");
    expect(missedSuggestions(w, "2027-03-17")).toEqual([]);
    const [s] = missedSuggestions(w, "2027-03-18"); // 15 Apr − 28 days
    expect(s.slot).toBe("2027-01-15");
    // Still open, nothing written to history.
    expect(status(w, "area-windows", "windows", "2027-04-20").nextDate).toBe("2027-01-15");
    expect(area(w, "area-windows").logs).toHaveLength(1);
  });

  it("Mark missed or Skip writes one entry on the owner's tap and moves to the next date", () => {
    for (const outcome of ["missed", "skipped"] as const) {
      const w = markSlot(dis(), "area-windows", "windows", outcome, "2027-01-15", "2027-03-20", "m1", AT);
      const entry = area(w, "area-windows").logs.find(l => l.id === "m1")!;
      expect(entry).toMatchObject({ outcome, slot: "2027-01-15", kind: "service" });
      expect(status(w, "area-windows", "windows", "2027-03-20").nextDate).toBe("2027-04-15");
      // The last done date stays the real one.
      expect(status(w, "area-windows", "windows", "2027-03-20").last?.date).toBe("2026-10-17");
      expect(missedSuggestions(w, "2027-03-20")).toEqual([]);
    }
  });

  it("Do now logs it done against the missed date", () => {
    const w = addLogEntry(dis(), "area-windows", done("now", "windows", "2027-03-20"));
    expect(area(w, "area-windows").logs.find(l => l.id === "now")!.slot).toBe("2027-01-15");
    expect(status(w, "area-windows", "windows", "2027-03-20").nextDate).toBe("2027-04-15");
  });
});

describe("Pause and resume (seasonal)", () => {
  it("a paused job has no chip, no due date and no Today", () => {
    const w = shack();
    expect(status(w, "area-outside", "ext").state).toBe("paused");
    expect(upkeepDue(w, "2026-08-01").some(i => i.refId === "ext")).toBe(false);
  });

  it("the planned resume date is offered, never acted on", () => {
    const w = shack();
    expect(resumeSuggestions(w, "2026-08-31")).toEqual([]);
    expect(resumeSuggestions(w, "2026-09-01").map(j => j.plan.id)).toEqual(["ext"]);
    expect(status(w, "area-outside", "ext", "2026-09-10").state).toBe("paused");
  });

  it("resumed: due from the resume day, so overdue counts from then (not from 14 Jun)", () => {
    const w = resumePlan(shack(), "area-outside", "ext", "2026-09-01", AT);
    const s = status(w, "area-outside", "ext", "2026-09-05");
    expect(s.nextDate).toBe("2026-09-01");
    expect(dueChip(area(w, "area-outside"), "2026-09-05")).toBe("overdue 4 days");
    const plan = area(w, "area-outside").plans.find(p => p.id === "ext")!;
    expect(plan.pausedOn).toBeUndefined();
    expect(plan.resumeOn).toBeUndefined();
  });
});

describe("Client jobs: offered, not booked", () => {
  it("follow-up once the lead is reached; upcoming before", () => {
    const w = dis();
    const [carpets, windows] = jobsAt(w, area(w, "site-di"), TODAY).flatMap(g => g.jobs);
    expect(carpets.stage).toBe("follow-up");
    expect(carpets.offerFrom).toBe("2026-11-21");
    expect(carpets.chip).toBe("due in 11 days");
    expect(windows.stage).toBe("upcoming");
    expect(windows.offerFrom).toBe("2026-12-18");
  });

  it("never takes workday time before booking: not in upkeep due, only Contact Di", () => {
    const w = dis();
    expect(upkeepDue(w, TODAY)).toEqual([]);
    const contacts = contactItems(w, TODAY);
    expect(contacts).toHaveLength(1);
    expect(contacts[0].person.name).toBe("Di");
    expect(contacts[0].minutes).toBe(10);
  });

  it("one Contact Di for several jobs ready at once", () => {
    const contacts = contactItems(dis(), "2026-12-20");
    expect(contacts).toHaveLength(1);
    expect(contacts[0].offers.map(o => o.job.plan.id)).toEqual(["carpets", "windows"]);
  });

  it("Check back keeps the last-done date and the cycle; it hides from Today until then", () => {
    const w = checkBack(dis(), "person-di", "2027-01-01", AT);
    expect(status(w, "area-carpets", "carpets").nextDate).toBe("2026-12-12");
    expect(area(w, "area-carpets").plans[0]).toEqual(area(dis(), "area-carpets").plans[0]);
    expect(contactItems(w, TODAY)).toEqual([]);
    const [offer] = offers(w, TODAY);
    expect(offer).toMatchObject({ ready: false, checkBack: "2027-01-01" });
    expect(contactItems(w, "2027-01-01")).toHaveLength(1);
  });

  it("No answer tries again in two days; Called clears it", () => {
    let w = noAnswer(dis(), "person-di", TODAY, AT);
    expect(w.people![0].nextContactDate).toBe("2026-12-03");
    w = called(w, "person-di", TODAY, AT);
    expect(w.people![0]).toMatchObject({ nextContactDate: null, lastContactDate: TODAY });
  });

  it("booked when its task is open; completed resets the cycle from that day", () => {
    let w = dis();
    w = { ...w, tasks: [task({ id: "book", placeId: "map-di", schedule: { ...emptyTaskSchedule(), date: "2026-12-10", time: "09:00", fixed: true } })] };
    w = { ...w, assets: w.assets!.map(a => (a.id === "area-carpets" ? { ...a, plans: a.plans.map(p => ({ ...p, taskId: "book" })) } : a)) };
    expect(jobsAt(w, area(w, "site-di"), TODAY)[0].jobs[0].stage).toBe("booked");
    expect(contactItems(w, TODAY)).toEqual([]);
    w = addLogEntry(w, "area-carpets", done("c", "carpets", "2026-12-10", { taskId: "book" }));
    expect(status(w, "area-carpets", "carpets", "2026-12-10").nextDate).toBe("2027-06-10");
  });
});

describe("Today: the daily upkeep time", () => {
  /** Both places on 19 Dec, carpets done 10 Dec: only Di's windows are left to offer. */
  function both(): Workspace {
    return shack(addLogEntry(dis(), "area-carpets", done("c", "carpets", "2026-12-10")));
  }

  it("a place's jobs only reach Today on days you're there or have a booking there", () => {
    const w = both();
    const day = "2026-12-19";
    const away = upkeepBudget(w, [], day, null);
    expect(away.taken.map(e => e.kind)).toEqual(["contact"]); // contact isn't held to a place
    const there = upkeepBudget(w, [], day, { lat: -36.83, lng: 139.85 });
    expect(there.taken.map(e => e.key)).toEqual(["upkeep:plan:area-outside:deck", "upkeep:plan:area-kitchen:kitchen"]);
    const booked = task({ id: "trip", placeId: "map-shack", schedule: { ...emptyTaskSchedule(), date: day } });
    expect(upkeepBudget(w, [booked], day, null).taken.some(e => e.key.includes("kitchen"))).toBe(true);
  });

  it("stops at the first that doesn't fit and names it", () => {
    const w = both();
    const b = upkeepBudget(w, [], "2026-12-19", { lat: -36.83, lng: 139.85 });
    expect(b.used).toBe(45);
    expect(b.next?.kind).toBe("contact");
    expect(b.next?.minutes).toBe(10);
    expect(b.waiting).toBe(1);
  });

  it("uses the owner's minutes, and always offers the first item", () => {
    const w = { ...both(), planning: { ...both().planning, upkeepMinutesPerDay: 10 } };
    const b = upkeepBudget(w, [], "2026-12-19", { lat: -36.83, lng: 139.85 });
    expect(b.taken).toHaveLength(1);
    expect(b.taken[0].minutes).toBe(15);
    expect(b.next?.key).toContain("kitchen");
  });

  it("never shows a job twice: a job whose task is on Today shows as the task", () => {
    let w = shack();
    const t = task({ id: "kit-task", title: "Kingston shack: Deep clean kitchen", placeId: "map-shack", schedule: { ...emptyTaskSchedule(), date: "2026-12-19" } });
    w = { ...w, tasks: [t], assets: w.assets!.map(a => (a.id === "area-kitchen" ? { ...a, plans: a.plans.map(p => ({ ...p, taskId: "kit-task" })) } : a)) };
    const plan = todayPlan(w, w.tasks, "2026-12-19", 9 * 60);
    const items = actNowItems(w, w.tasks, plan, "2026-12-19", { lat: -36.83, lng: 139.85 });
    expect(items.filter(i => i.upkeep?.refId === "kitchen")).toEqual([]);
    expect(items.filter(i => i.taskId === "kit-task").length).toBeLessThanOrEqual(1);
  });

  it("Today's act-now list carries Contact Di with its reason", () => {
    const w = dis();
    const plan = todayPlan(w, w.tasks, TODAY, 9 * 60);
    const items = actNowItems(w, w.tasks, plan, TODAY, null);
    const contact = items.find(i => i.kind === "contact")!;
    expect(contact.title).toBe("Contact Di");
    expect(contact.reason).toBe("Carpets due 12 Dec · about 10 min");
  });

  it("the widget count (server, no position) follows the budget", () => {
    let w = base();
    w = addAsset(w, newAsset("home", "Home", "place", AT));
    for (let i = 0; i < 6; i++) {
      w = addAsset(w, newAsset(`a${i}`, `Area ${i}`, "area", AT, { placeId: "home" }));
      w = addPlan(w, `a${i}`, job(`j${i}`, { every: { n: 1, unit: "weeks" }, startDate: "2026-11-20", minutes: 20 }));
    }
    // Six 20-minute jobs due, no map place: 45 min offers two.
    expect(actNowCount(w, w.tasks, TODAY, 9 * 60)).toBe(2);
  });
});

describe("Records", () => {
  it("an area must be in a place, and keeps being an area", () => {
    let w = base();
    expect(addAsset(w, newAsset("x", "Kitchen", "area", AT))).toBe(w);
    w = shack();
    expect(editAsset(w, "area-kitchen", { type: "appliance" }, AT)).toBe(w);
    expect(editAsset(w, "site-shack", { type: "vehicle" }, AT)).toBe(w);
  });

  it("deleting a place removes its areas; with history they're retired instead (Work, 2 Dec)", () => {
    const empty = base();
    let fresh = addAsset(empty, newAsset("site-x", "Spare", "place", AT));
    fresh = addAsset(fresh, newAsset("area-x", "Shed", "area", AT, { placeId: "site-x" }));
    expect(removeAsset(fresh, "site-x", AT).assets).toEqual([]);
    const w = removeAsset(shack(), "site-shack", AT);
    expect(w.assets!.map(a => a.status)).toEqual(["retired", "retired", "retired", "retired"].slice(0, w.assets!.length));
    expect(w.assets!.length).toBeGreaterThan(0);
  });

  it("new fields survive a save and load; older records still load", () => {
    let w = markSlot(dis(), "area-windows", "windows", "missed", "2027-01-15", "2027-03-20", "m1", AT);
    w = shack(w);
    w = { ...w, planning: { ...w.planning!, upkeepMinutesPerDay: 60 } };
    const json = JSON.parse(JSON.stringify(w));
    expect(validateAssets(json.assets)).toEqual(w.assets);
    const loaded = validateWorkspace(json);
    expect(loaded.planning?.upkeepMinutesPerDay).toBe(60);
    expect(loaded.assets).toEqual(w.assets);
  });

  it("rejects a set-dates job without a first date", () => {
    const json = JSON.parse(JSON.stringify(shack().assets));
    json[1].plans[0].countsFrom = "set-dates";
    expect(() => validateAssets(json)).toThrow(/set dates/);
  });
});
