import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { emptyRepeat, emptyTaskSchedule } from "./time";
import {
  addAsset,
  addLogEntry,
  addPlan,
  assetsForConnector,
  editPlan,
  editWorkFields,
  findAsset,
  newAsset,
  planStatus,
  removeAsset,
  removePlan,
  upkeepDue,
} from "./assets";
import { jobsAt, offers } from "./areas";
import { photoHashes, type TaskPhoto } from "./photos";
import { validateWorkspace } from "./transfer";
import type { AssetLogEntry, AssetServicePlan, Workspace } from "./types";
import {
  addRooms,
  addToCard,
  applySpread,
  followUpClient,
  heldOver,
  historyNote,
  leaveShortfall,
  markAllRooms,
  markExtra,
  markRoom,
  moveToExtras,
  newDraft,
  roomsOf,
  saveVisit,
  shortfalls,
  spreadFirstDates,
  STARTER_ROOMS,
  visitPlan,
  visitsAt,
  visitSummary,
  visitTime,
  waitingPhotos,
  withUploaded,
  workDays,
  type VisitDraft,
} from "./work";

const AT = "2026-12-02T09:00:00+10:30";
const DAY = "2026-12-02"; // a Wednesday; Di's is weekly on Wednesdays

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
    places: [{ id: "map-di", name: "11 Cygnet Ct", address: "", lat: -34.95, lng: 138.51, radius: 150 }],
    people: [
      { id: "person-di", name: "Di", relationship: "Client", context: "", lastContactDate: null, nextContactDate: null, status: "active", createdAt: AT, updatedAt: AT },
    ],
  };
}

function plan(id: string, patch: Partial<AssetServicePlan>): AssetServicePlan {
  return { id, name: id, everyMonths: null, everyMeter: null, startDate: null, startReading: null, listTemplateId: null, taskId: null, createdAt: AT, updatedAt: AT, ...patch };
}
function done(id: string, planId: string, date: string, patch: Partial<AssetLogEntry> = {}): AssetLogEntry {
  return { id, kind: "service", date, reading: null, cost: null, by: "", notes: "", conditionAfter: null, planId, taskId: null, createdAt: AT, updatedAt: AT, ...patch };
}
const weeks = (n: number) => ({ n, unit: "weeks" as const });
const photo = (n: number): TaskPhoto => ({ id: `photo-${n}`, hash: String(n % 10).repeat(64), addedAt: AT, label: null, width: 10, height: 10, bytes: 100, markup: [] });

/** Di's: weekly 3-hour visit on Wednesdays from 2 Dec, 30 min of extras, Kitchen and Bathroom. */
function dis(extraMinutes = 30): Workspace {
  let w = base();
  w = {
    ...w,
    tasks: [
      {
        ...createTask({ id: "visit-task", title: "Di cleaning", schedule: { ...emptyTaskSchedule(), date: DAY, time: "09:00", minutes: 180, repeat: emptyRepeat("weekly") } }, AT),
        placeId: "map-di",
      },
    ],
  };
  w = addAsset(w, newAsset("site-di", "Di's", "place", AT, { mapPlaceId: "map-di", personId: "person-di", meter: null, visit: { extraMinutes }, instructions: "Key in the lockbox, code 4411" }));
  w = addAsset(w, newAsset("area-kitchen", "Kitchen", "area", AT, { placeId: "site-di", meter: null, spec: "Benches, sink, floor" }));
  w = addAsset(w, newAsset("area-bath", "Bathroom", "area", AT, { placeId: "site-di", meter: null }));
  return w;
}
function withJob(w: Workspace, areaId: string, id: string, patch: Partial<AssetServicePlan>, lastDone?: string): Workspace {
  w = addPlan(w, areaId, plan(id, patch));
  return lastDone ? addLogEntry(w, areaId, done(`done-${id}`, id, lastDone)) : w;
}
const site = (w: Workspace) => findAsset(w, "site-di")!;
const ids = (list: { job: { plan: { id: string } } }[]) => list.map(p => p.job.plan.id);
let n = 0;
const newId = (kind: "area" | "plan") => `${kind}-gen-${++n}`;

function draftOf(w: Workspace, visitId = "visit-a", day = DAY): VisitDraft {
  return newDraft(w, site(w), day, visitId, AT);
}

describe("Work: choosing extras for a visit", () => {
  it("keeps searching for smaller jobs that fit, and shows the rest", () => {
    // 30 min; in order 20, 25, 10 → takes 20 and 10; 25 didn't fit.
    let w = dis();
    w = withJob(w, "area-kitchen", "j20", { every: weeks(4), minutes: 20 }, "2026-10-21"); // 6 of 4 weeks
    w = withJob(w, "area-kitchen", "j25", { every: weeks(4), minutes: 25 }, "2026-10-28"); // 5 of 4
    w = withJob(w, "area-bath", "j10", { every: weeks(4), minutes: 10 }, "2026-11-04"); // 4 of 4
    const p = visitPlan(w, site(w), DAY);
    expect(ids(p.chosen)).toEqual(["j20", "j10"]);
    expect(ids(p.didntFit)).toEqual(["j25"]);
    expect(p.used).toBe(30);
  });

  it("always takes the first, so a long job can't wait for ever", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "big", { every: weeks(4), minutes: 45 }, "2026-10-28");
    expect(ids(visitPlan(w, site(w), DAY).chosen)).toEqual(["big"]);
  });

  it("orders set dates first, then by how far past due against each job's interval", () => {
    let w = dis(200);
    w = withJob(w, "area-kitchen", "five-of-four", { every: weeks(4), minutes: 10 }, "2026-10-28"); // 5/4 = 1.25
    w = withJob(w, "area-kitchen", "nine-of-six", { every: weeks(6), minutes: 10 }, "2026-09-30"); // 9/6 = 1.5
    w = withJob(w, "area-bath", "set", { every: { n: 3, unit: "months" }, countsFrom: "set-dates", startDate: "2026-09-08", minutes: 20 }, "2026-09-09"); // next 8 Dec
    const p = visitPlan(w, site(w), DAY);
    expect(ids(p.chosen)).toEqual(["set", "nine-of-six", "five-of-four"]);
    expect(p.chosen[0].reason).toBe("set date 8 Dec");
    // Reasons are words, never a number or rank.
    for (const pick of p.chosen) expect(pick.reason).toMatch(/^(set date|held over|overdue|due|not done)/);
  });

  it("only shows extras due before the next visit", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "soon", { every: weeks(4), minutes: 5 }, "2026-11-10"); // due 8 Dec, before 9 Dec
    w = withJob(w, "area-kitchen", "later", { every: weeks(4), minutes: 5 }, "2026-11-12"); // due 10 Dec
    const p = visitPlan(w, site(w), DAY);
    expect(p.nextVisit).toBe("2026-12-09");
    expect(ids(p.chosen)).toEqual(["soon"]);
    expect(p.chosen[0].reason).toBe("due before next visit");
  });

  it("puts a job left out at 2 visits first, counted from saved visits", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "small", { every: weeks(1), minutes: 20 }, "2026-11-11");
    w = withJob(w, "area-bath", "behind", { every: weeks(4), minutes: 25 }, "2026-11-01");
    // Two visits leave "behind" out (didn't fit).
    for (const [vid, day] of [["visit-1", "2026-11-18"], ["visit-2", "2026-11-25"]] as const) {
      const d = newDraft(w, site(w), day, vid, AT);
      expect(d.didntFit).toContain("behind");
      w = saveVisit(w, markExtra(d, "small", "area-kitchen", "done", AT), "done", AT);
    }
    expect(heldOver(site(w), findAsset(w, "area-bath")!, "behind", DAY)).toBe(2);
    const p = visitPlan(w, site(w), DAY);
    expect(ids(p.chosen)[0]).toBe("behind");
    expect(p.chosen[0].reason).toBe("held over 2 visits");
  });

  it("a Done from anywhere starts the held-over count again", () => {
    let w = dis();
    w = withJob(w, "area-bath", "behind", { every: weeks(4), minutes: 25 }, "2026-10-28");
    w = withJob(w, "area-kitchen", "small", { every: weeks(4), minutes: 20 }, "2026-10-14");
    w = saveVisit(w, newDraft(w, site(w), "2026-11-25", "visit-1", AT), "done", AT);
    w = addLogEntry(w, "area-bath", done("rooms-tab", "behind", "2026-11-27"));
    expect(heldOver(site(w), findAsset(w, "area-bath")!, "behind", DAY)).toBe(0);
  });

  it("a job never done here shows, with no invented history", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "new", { every: weeks(4), minutes: 10 });
    const p = visitPlan(w, site(w), DAY);
    expect(p.chosen[0].reason).toBe("not done here yet");
    expect(p.chosen[0].job.lastText).toBe("Not done here yet");
    const counted = editPlan(w, "area-kitchen", "new", { startDate: "2026-11-20" }, AT);
    const job = jobsAt(counted, site(counted), DAY)[0].jobs[0];
    expect(job.lastText).toBe("Counting from 20 Nov · not done here yet");
    expect(findAsset(counted, "area-kitchen")!.logs).toEqual([]);
  });
});

describe("Work: kinds of work", () => {
  it("To offer jobs never appear on the card, and included extras never in To offer", () => {
    let w = dis(200);
    w = withJob(w, "area-kitchen", "included", { every: weeks(4), minutes: 10 }, "2026-10-28");
    w = withJob(w, "area-kitchen", "carpets", { every: { n: 6, unit: "months" }, minutes: 180, offered: true }, "2026-06-10");
    expect(ids(visitPlan(w, site(w), DAY).chosen)).toEqual(["included"]);
    expect(offers(w, DAY).map(o => o.job.plan.id)).toEqual(["carpets"]);
  });

  it("client extras don't use the home upkeep time", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "included", { every: weeks(4), minutes: 10 }, "2026-10-28");
    expect(upkeepDue(w, DAY)).toEqual([]);
  });
});

describe("Work: the draft and Save visit", () => {
  function ready(): Workspace {
    let w = dis();
    w = withJob(w, "area-kitchen", "fronts", { every: weeks(4), minutes: 10 }, "2026-10-28");
    w = withJob(w, "area-bath", "grout", { every: weeks(4), minutes: 10 }, "2026-11-04");
    return w;
  }

  it("a draft changes nothing; clocks move only on Save visit", () => {
    const w = ready();
    let d = draftOf(w);
    d = markAllRooms(d, ["area-kitchen", "area-bath"], AT);
    d = markExtra(d, "fronts", "area-kitchen", "done", AT);
    const kitchen = findAsset(w, "area-kitchen")!;
    expect(planStatus(kitchen, kitchen.plans[0], DAY).nextDate).toBe("2026-11-25");
    const saved = saveVisit(w, d, "done", AT);
    const after = findAsset(saved, "area-kitchen")!;
    expect(planStatus(after, after.plans[0], DAY).nextDate).toBe("2026-12-30");
  });

  it("both views share one draft: a room ticked is ticked", () => {
    let d = draftOf(ready());
    d = markRoom(d, "area-kitchen", true, AT);
    expect(d.rooms["area-kitchen"].done).toBe(true);
    d = markAllRooms(d, ["area-kitchen", "area-bath"], AT);
    expect(Object.values(d.rooms).every(r => r.done)).toBe(true);
  });

  it("saving the same visit twice gives one visit entry and one entry per extra", () => {
    let w = ready();
    let d = markExtra(draftOf(w), "fronts", "area-kitchen", "done", AT);
    d = markAllRooms(d, ["area-kitchen", "area-bath"], AT);
    const once = saveVisit(w, d, "done", AT);
    const twice = saveVisit(once, d, "done", AT);
    expect(twice).toBe(once);
    expect(visitsAt(site(twice))).toHaveLength(1);
    expect(findAsset(twice, "area-kitchen")!.logs.filter(l => l.visitId === "visit-a")).toHaveLength(1);
    w = once;
    expect(w.tasks.find(t => t.id === "visit-task")!.state).toBe("done");
  });

  it("two visits on the same day stay separate", () => {
    let w = ready();
    w = saveVisit(w, markExtra(draftOf(w, "visit-am"), "fronts", "area-kitchen", "done", AT), "done", AT);
    w = saveVisit(w, markExtra(draftOf(w, "visit-pm"), "grout", "area-bath", "done", AT), "done", AT);
    expect(visitsAt(site(w)).map(v => v.entry.id).sort()).toEqual(["visit-am", "visit-pm"]);
  });

  it("a draft with photos still waiting for signal isn't saved", () => {
    const w = ready();
    let d = draftOf(w);
    d = { ...d, photos: [{ id: "p1", waiting: true }] };
    expect(waitingPhotos(d)).toHaveLength(1);
    expect(saveVisit(w, d, "done", AT)).toBe(w);
    d = withUploaded(d, new Map([["p1", photo(1)]]));
    expect(waitingPhotos(d)).toHaveLength(0);
    const saved = saveVisit(w, d, "done", AT);
    expect(visitsAt(site(saved))[0].entry.photos).toEqual([photo(1)]);
    expect(photoHashes(saved).has(photo(1).hash)).toBe(true);
  });

  it("Visit didn't happen: one entry, nothing done, the day's visit skipped", () => {
    const w = ready();
    const saved = saveVisit(w, { ...draftOf(w), note: "Di unwell" }, "cancelled-client", AT);
    const [visit] = visitsAt(site(saved));
    expect(visit.record).toMatchObject({ status: "cancelled-client", rooms: [], extras: [] });
    const kitchen = findAsset(saved, "area-kitchen")!;
    expect(kitchen.logs).toHaveLength(1); // only the old Done
    expect(planStatus(kitchen, kitchen.plans[0], DAY).nextDate).toBe("2026-11-25");
    const task = saved.tasks.find(t => t.id === "visit-task")!;
    expect(task.state).not.toBe("done");
    expect(task.schedule.date).toBe("2026-12-09");
  });

  it("Checked, fine is an inspection: due date unchanged, off the card until the next visit", () => {
    let w = ready();
    w = saveVisit(w, markExtra(draftOf(w), "fronts", "area-kitchen", "checked", AT), "done", AT);
    const kitchen = findAsset(w, "area-kitchen")!;
    expect(kitchen.logs.find(l => l.visitId === "visit-a")).toMatchObject({ outcome: "checked", what: "fronts" });
    expect(planStatus(kitchen, kitchen.plans[0], DAY).nextDate).toBe("2026-11-25");
    expect(ids(visitPlan(w, site(w), DAY).chosen)).not.toContain("fronts");
    expect(ids(visitPlan(w, site(w), "2026-12-09").chosen)).toContain("fronts");
  });

  it("Not today keeps the job due, with the reason and photos in history", () => {
    let w = ready();
    const d = markExtra(draftOf(w), "grout", "area-bath", "not-done", AT, { reason: "Out of time", note: "Started", photos: [{ id: "p", photo: photo(2) }] });
    w = saveVisit(w, d, "done", AT);
    const bath = findAsset(w, "area-bath")!;
    expect(bath.logs.find(l => l.visitId === "visit-a")).toMatchObject({ outcome: "not-done", notes: "Out of time · Started", photos: [photo(2)] });
    expect(planStatus(bath, bath.plans[0], DAY).state).toBe("due");
  });

  it("a room not done is recorded with its reason; extras left on the card count as not done", () => {
    let w = ready();
    let d = markRoom(draftOf(w), "area-kitchen", true, AT);
    d = markRoom(d, "area-bath", false, AT, { reason: "Couldn't get in", photos: [{ id: "p", photo: photo(3) }] });
    const summary = visitSummary(w, d);
    expect(summary.roomsDone).toEqual(["Kitchen"]);
    expect(summary.roomsNot).toEqual([{ name: "Bathroom", reason: "Couldn't get in" }]);
    w = saveVisit(w, d, "done", AT);
    const [v] = visitsAt(site(w));
    expect(v.record.rooms).toEqual([
      { areaId: "area-kitchen", name: "Kitchen", done: true },
      { areaId: "area-bath", name: "Bathroom", done: false, reason: "Couldn't get in" },
    ]);
    expect(v.record.extras.map(x => x.outcome)).toEqual(["not-done", "not-done"]);
    expect(v.entry.photos).toEqual([photo(3)]);
  });

  it("a job pulled onto the card from Didn't fit counts as on the card", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "a", { every: weeks(4), minutes: 30 }, "2026-10-21");
    w = withJob(w, "area-bath", "b", { every: weeks(4), minutes: 20 }, "2026-10-28");
    let d = draftOf(w);
    expect(d.didntFit).toEqual(["b"]);
    d = addToCard(d, "b", AT);
    expect(visitSummary(w, d).extras.map(x => x.outcome)).toEqual(["not-done", "not-done"]);
  });

  it("history reads the same after the job is renamed, re-timed or removed", () => {
    let w = ready();
    w = saveVisit(w, markExtra(draftOf(w), "fronts", "area-kitchen", "done", AT), "done", AT);
    w = editPlan(w, "area-kitchen", "fronts", { name: "Cupboard doors", every: weeks(6) }, AT);
    expect(visitsAt(site(w))[0].record.extras[0]).toMatchObject({ what: "fronts", every: "every 4 weeks" });
    w = removePlan(w, "area-kitchen", "fronts", AT);
    const entry = findAsset(w, "area-kitchen")!.logs.find(l => l.visitId === "visit-a")!;
    expect(entry).toMatchObject({ planId: null, what: "fronts" });
    expect(() => validateWorkspace(w)).not.toThrow();
  });

  it("removing a room or client place with history retires it", () => {
    let w = ready();
    w = saveVisit(w, markExtra(draftOf(w), "fronts", "area-kitchen", "done", AT), "done", AT);
    const roomGone = removeAsset(w, "area-kitchen", AT);
    expect(findAsset(roomGone, "area-kitchen")).toMatchObject({ status: "retired" });
    const placeGone = removeAsset(w, "site-di", AT);
    expect(findAsset(placeGone, "site-di")).toMatchObject({ status: "retired" });
    expect(findAsset(placeGone, "area-bath")).toMatchObject({ status: "retired" });
    expect(visitsAt(findAsset(placeGone, "site-di")!)).toHaveLength(1);
  });

  it("a saved visit passes workspace validation", () => {
    let w = ready();
    let d = markAllRooms(draftOf(w), ["area-kitchen"], AT);
    d = markExtra(d, "fronts", "area-kitchen", "checked", AT);
    d = { ...d, problems: [{ id: "x", text: "Grout going dark", photos: [] }] };
    w = saveVisit(w, d, "done", AT);
    expect(() => validateWorkspace(w)).not.toThrow();
    const broken = JSON.parse(JSON.stringify(w)) as Workspace;
    broken.assets!.find(a => a.id === "area-bath")!.logs.push({ ...visitsAt(site(w))[0].entry, id: "x-visit" });
    expect(() => validateWorkspace(broken)).toThrow();
  });
});

describe("Work: changes to a job", () => {
  it("changing 4 to 6 weeks counts from the last Done, with no new Done", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "fronts", { every: weeks(4) }, "2026-11-04");
    w = editPlan(w, "area-kitchen", "fronts", { every: weeks(6) }, AT);
    const kitchen = findAsset(w, "area-kitchen")!;
    expect(planStatus(kitchen, kitchen.plans[0], DAY).nextDate).toBe("2026-12-16");
    expect(kitchen.logs).toHaveLength(1);
  });

  it("Done early from the Rooms tab restarts the clock from that day", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "fridge", { every: { n: 3, unit: "months" } }, "2026-09-20"); // due 20 Dec
    w = addLogEntry(w, "area-kitchen", done("early", "fridge", DAY));
    const kitchen = findAsset(w, "area-kitchen")!;
    expect(planStatus(kitchen, kitchen.plans[0], DAY).nextDate).toBe("2027-03-02");
  });

  it("set dates at month-end still hold (31st and 29 Feb)", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "eom", { every: { n: 1, unit: "months" }, countsFrom: "set-dates", startDate: "2027-01-31" });
    w = addLogEntry(w, "area-kitchen", done("jan", "eom", "2027-01-31"));
    const kitchen = findAsset(w, "area-kitchen")!;
    expect(planStatus(kitchen, kitchen.plans[0], "2027-02-01").nextDate).toBe("2027-02-28");
    let leap = withJob(dis(), "area-bath", "leap", { every: { n: 12, unit: "months" }, countsFrom: "set-dates", startDate: "2028-02-29" });
    leap = addLogEntry(leap, "area-bath", done("y1", "leap", "2028-02-29"));
    const bath = findAsset(leap, "area-bath")!;
    expect(planStatus(bath, bath.plans[0], "2028-03-01").nextDate).toBe("2029-02-28");
  });
});

describe("Work: Weekly reset shortfalls (advisory)", () => {
  function visits(w: Workspace, days: string[], roomsDone: boolean, reason?: string): Workspace {
    for (const [i, day] of days.entries()) {
      let d = newDraft(w, site(w), day, `visit-s${i}-${day}`, AT);
      d = roomsDone ? markAllRooms(d, ["area-kitchen", "area-bath"], AT) : markRoom(markRoom(d, "area-kitchen", true, AT), "area-bath", false, AT, { reason });
      w = saveVisit(w, d, "done", AT);
    }
    return w;
  }
  function busy(): Workspace {
    let w = dis();
    w = { ...w, assets: w.assets!.map(a => (a.id === "site-di" ? { ...a, visit: { minutes: 180, extraMinutes: 30 } } : a)) };
    w = withJob(w, "area-kitchen", "a", { every: weeks(1), minutes: 25 }, "2026-10-01");
    w = withJob(w, "area-bath", "b", { every: weeks(1), minutes: 15 }, "2026-10-01");
    return w;
  }
  const days = ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"];

  it("extras short with every room done: offers moving time, showing what regular keeps", () => {
    const w = visits(busy(), days, true);
    const [s] = shortfalls(w, DAY);
    // a (25 min) didn't fit at each of the 4 visits.
    expect(s).toMatchObject({ kind: "extras", count: 4, of: 4, shortMinutes: 25 });
    expect(s.time.regularMinutes).toBe(150);
    // Nothing changes until the tap.
    expect(visitTime(w, site(w)).extraMinutes).toBe(30);
    const moved = moveToExtras(w, "site-di", s.shortMinutes, DAY, AT);
    expect(visitTime(moved, site(moved))).toMatchObject({ extraMinutes: 55, regularMinutes: 125 });
    expect(shortfalls(moved, DAY)).toEqual([]);
  });

  it("rooms left out of time: the visit is short, and moving time isn't offered", () => {
    const w = visits(busy(), days, false, "Out of time");
    const [s] = shortfalls(w, DAY);
    expect(s.kind).toBe("contract");
    const followed = followUpClient(w, "site-di", DAY, AT);
    expect(followed.people![0].nextContactDate).toBe(DAY);
    expect(shortfalls(followed, DAY)).toEqual([]);
  });

  it("Leave it stays quiet until a newer visit", () => {
    let w = visits(busy(), days, true);
    w = leaveShortfall(w, "site-di", "2026-11-26", AT);
    expect(shortfalls(w, DAY)).toEqual([]);
    w = visits(w, ["2026-12-02"], true);
    expect(shortfalls(w, DAY)).toHaveLength(1);
  });

  it("showing Work and the card writes nothing", () => {
    const w = visits(busy(), days, true);
    const before = JSON.stringify(w);
    workDays(w, DAY);
    visitPlan(w, site(w), DAY);
    shortfalls(w, DAY);
    spreadFirstDates(w, site(w), DAY);
    expect(JSON.stringify(w)).toBe(before);
  });
});

describe("Work: setting up a client place", () => {
  it("starter rooms come in with every job not done here yet", () => {
    let w = dis();
    w = addRooms(w, "site-di", STARTER_ROOMS, AT, newId);
    const rooms = jobsAt(w, site(w), DAY);
    expect(rooms.map(r => r.area.name)).toEqual(["Kitchen", "Bathroom", "Kitchen", "Bathroom", "Bedroom", "Lounge", "Laundry", "Hallway"]);
    const jobs = rooms.flatMap(r => r.jobs);
    expect(jobs).toHaveLength(18);
    expect(jobs.every(j => j.lastText === "Not done here yet")).toBe(true);
    expect(rooms[2].area.spec).toBe("Benches, sink, appliance fronts, floor");
  });

  it("copying rooms from another client copies names, specs and intervals, never history", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "fronts", { name: "Cupboard fronts", every: weeks(4), minutes: 10 }, "2026-11-04");
    w = addAsset(w, newAsset("site-jen", "Jenny's", "place", AT, { meter: null }));
    w = addRooms(w, "site-jen", roomsOf(w, "site-di"), AT, newId);
    const jen = jobsAt(w, findAsset(w, "site-jen")!, DAY);
    expect(jen.map(r => r.area.name)).toEqual(["Kitchen", "Bathroom"]);
    expect(jen[0].area.spec).toBe("Benches, sink, floor");
    expect(jen[0].jobs[0]).toMatchObject({ lastText: "Not done here yet" });
    expect(jen[0].area.logs).toEqual([]);
  });

  it("spreading first dates sets only start dates, each due on a coming visit within its extra time", () => {
    let w = addRooms(dis(), "site-di", STARTER_ROOMS.slice(0, 2), AT, newId);
    const spread = spreadFirstDates(w, site(w), DAY);
    expect(spread).toHaveLength(6);
    const per = new Map<string, number[]>();
    for (const s of spread) {
      const area = findAsset(w, s.areaId)!;
      per.set(s.visit, [...(per.get(s.visit) ?? []), area.plans.find(p => p.id === s.planId)!.minutes ?? 15]);
    }
    // Each visit stays within its 30 min, unless one job alone is longer.
    for (const list of per.values()) expect(list.reduce((a, b) => a + b, 0) <= 30 || list.length === 1).toBe(true);
    expect(per.size).toBeGreaterThan(1);
    w = applySpread(w, spread, AT);
    const logs = (w.assets ?? []).reduce((total, a) => total + a.logs.length, 0);
    expect(logs).toBe(0);
    for (const s of spread) {
      const area = findAsset(w, s.areaId)!;
      const p = area.plans.find(x => x.id === s.planId)!;
      expect(planStatus(area, p, DAY).nextDate).toBe(s.visit);
    }
  });
});

describe("Work: privacy", () => {
  it("connectors never see instructions, specs, notes, reasons or photo ids", () => {
    let w = dis();
    w = withJob(w, "area-kitchen", "fronts", { every: weeks(4), minutes: 10 }, "2026-10-28");
    const d = markExtra(draftOf(w), "fronts", "area-kitchen", "not-done", AT, { reason: "Client asked", note: "Dog asleep on rug", photos: [{ id: "p", photo: photo(4) }] });
    w = saveVisit(w, { ...d, note: "Alarm 7788" }, "done", AT);
    w = editWorkFields(w, "site-di", { instructions: "Key in the lockbox, code 4411" }, AT);
    const seen = JSON.stringify(assetsForConnector(w, DAY));
    for (const secret of ["4411", "Benches, sink", "Dog asleep", "Client asked", "Alarm 7788", photo(4).hash]) expect(seen).not.toContain(secret);
  });

  it("the history note shows only once 80% of the limit is used", () => {
    expect(historyNote(dis())).toBeNull();
  });
});
