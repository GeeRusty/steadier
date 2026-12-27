import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { exportBackup, parseBackup, validateWorkspace } from "./transfer";
import { addBlock, blocksOf, dayBlocks, deleteBlock } from "./blocks";
import {
  backToTray,
  freeMinutes,
  nextFreeStart,
  placeFromTray,
  placedIn,
  setTaskZone,
  setTrayReason,
  trayFor,
  trayZone,
  zoneBands,
  zoneWeekLines,
} from "./zones";
import type { Task, Workspace } from "./types";

const AT = "2026-12-27T09:00:00+10:30";
const TODAY = "2026-12-28"; // a Monday

function ws(tasks: Task[] = []): Workspace {
  return {
    version: 2,
    tasks,
    projects: [],
    focus: null,
    intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: AT, lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [],
    reviews: [],
    goals: [],
  };
}

const mins = (h: number, m = 0) => h * 60 + m;

function task(id: string, title: string, estimate = 30, zone: string | null = "z-admin"): Task {
  const t = { ...createTask({ title, id }), estimate };
  return zone ? setTaskZone(t, zone, AT) : t;
}

function setup(): Workspace {
  let w = ws([task("t1", "Invoices"), task("t2", "Quotes", 45), task("t3", "Call bank", 15, null)]);
  w = addBlock(w, { name: "Admin", start: "09:00", minutes: 120, repeat: [1, 2, 3, 4, 5], firstDate: "2026-12-01" }, "z-admin", AT);
  w = addBlock(w, { name: "Work", start: "12:00", minutes: 180, repeat: [1, 2, 3, 4, 5], firstDate: "2026-12-01" }, "z-work", AT);
  return w;
}

describe("zones: bands and free time", () => {
  it("free time takes out bookings and placed tasks, overlaps counted once", () => {
    expect(freeMinutes(mins(9), mins(11), [])).toBe(120);
    expect(freeMinutes(mins(9), mins(11), [{ start: mins(9, 30), minutes: 30 }, { start: mins(9, 45), minutes: 30 }, { start: mins(10, 45), minutes: 60 }])).toBe(60);
    const bands = zoneBands(blocksOf(setup()), TODAY, [{ start: mins(10), minutes: 30 }]);
    expect(bands.map(b => [b.block.block.name, b.freeMinutes])).toEqual([["Admin", 90], ["Work", 180]]);
  });

  it("the tray shows the zone on now, else the next one today", () => {
    const bands = zoneBands(blocksOf(setup()), TODAY, []);
    expect(trayZone(bands, mins(9, 30))?.block.block.name).toBe("Admin");
    expect(trayZone(bands, mins(11, 30))?.block.block.name).toBe("Work");
    expect(trayZone(bands, mins(16))).toBeNull();
    expect(trayZone(bands, null)?.block.block.name).toBe("Admin");
  });
});

describe("zones: the tray", () => {
  it("lists the zone's open tasks with no time; Place puts one in the first free spot", () => {
    const w = setup();
    const admin = dayBlocks(blocksOf(w), TODAY)[0];
    expect(trayFor(w.tasks, "z-admin", TODAY).map(t => t.title)).toEqual(["Invoices", "Quotes"]);
    const placed = placeFromTray(w, "t2", admin, TODAY, [{ start: mins(9), minutes: 30 }], mins(8), AT)!;
    expect(placed.tasks.find(t => t.id === "t2")?.schedule).toMatchObject({ date: TODAY, time: "09:30", fixed: false });
    expect(trayFor(placed.tasks, "z-admin", TODAY).map(t => t.title)).toEqual(["Invoices"]);
    expect(placedIn(placed.tasks, admin, TODAY).map(t => t.title)).toEqual(["Quotes"]);
    // From now on today, and never past the zone's end.
    expect(nextFreeStart(admin, 30, [], mins(9, 52))).toBe(mins(9, 55));
    expect(nextFreeStart(admin, 30, [{ start: mins(9), minutes: 100 }], mins(9))).toBeNull();
    expect(placeFromTray(w, "t1", admin, TODAY, [{ start: mins(9), minutes: 110 }], mins(9), AT)).toBeNull();
  });

  it("booked and repeating tasks never go in a tray", () => {
    const booked = task("t9", "Dentist");
    booked.schedule = { ...booked.schedule, date: TODAY, time: "09:30", fixed: true };
    const w = { ...setup(), tasks: [...setup().tasks, booked] };
    expect(trayFor(w.tasks, "z-admin", TODAY).map(t => t.id)).not.toContain("t9");
    expect(placedIn(w.tasks, dayBlocks(blocksOf(w), TODAY)[0], TODAY).map(t => t.id)).not.toContain("t9");
    expect(backToTray(w, "t9", TODAY, AT, "e1")).toBe(w);
  });
});

describe("zones: back to tray", () => {
  it("is Not now: the time goes, the pass-over count goes up, the reason is optional", () => {
    let w = setup();
    const admin = dayBlocks(blocksOf(w), TODAY)[0];
    w = placeFromTray(w, "t1", admin, TODAY, [], mins(9), AT)!;
    w = backToTray(w, "t1", TODAY, AT, "e1");
    const t1 = w.tasks.find(t => t.id === "t1")!;
    expect([t1.schedule.date, t1.schedule.time, t1.passOverCount]).toEqual([null, null, 1]);
    expect(trayFor(w.tasks, "z-admin", TODAY).map(t => t.id)).toContain("t1");
    expect(blocksOf(w).trayEvents).toEqual([{ id: "e1", taskId: "t1", blockId: "z-admin", date: TODAY, reason: null, at: AT }]);
    w = setTrayReason(w, "e1", "blocked");
    expect(blocksOf(w).trayEvents?.[0].reason).toBe("blocked");
    expect(blocksOf(setTrayReason(w, "e1", "blocked")).trayEvents?.[0].reason).toBeNull();
  });

  it("the weekly line says only what happened: done, and why things went back", () => {
    let w = setup();
    w = backToTray(w, "t1", TODAY, AT, "e1");
    w = setTrayReason(w, "e1", "blocked");
    w = { ...w, tasks: w.tasks.map(t => (t.id === "t2" ? { ...t, state: "done", completedAt: "2026-12-28T10:00:00+10:30" } : t)) };
    expect(zoneWeekLines(w, TODAY)).toEqual(["Admin: 1 done. Back to tray mostly: Blocked."]);
    expect(zoneWeekLines(setup(), TODAY)).toEqual([]);
    expect(zoneWeekLines(w, TODAY).join(" ")).not.toMatch(/missed|planned|%|score|streak/i);
  });
});

describe("zones: saving", () => {
  it("a task's zone and the tray reasons survive a backup; a deleted block clears the zone", () => {
    let w = backToTray(setup(), "t1", TODAY, AT, "e1");
    w = setTrayReason(w, "e1", "moved");
    const restored = parseBackup(exportBackup(w));
    expect(restored.tasks.find(t => t.id === "t1")?.zoneId).toBe("z-admin");
    expect(blocksOf(restored).trayEvents?.[0].reason).toBe("moved");
    const gone = deleteBlock(w, "z-admin", AT).workspace;
    expect(gone.tasks.some(t => t.zoneId === "z-admin")).toBe(false);
    // Loaded with a zone that no longer exists: the zone goes, the task stays.
    const stray = validateWorkspace(JSON.parse(JSON.stringify({ ...w, blocks: { ...blocksOf(w), blocks: [], trayEvents: [] } })));
    expect(stray.tasks.map(t => [t.id, t.zoneId ?? null])).toEqual([["t1", null], ["t2", null], ["t3", null]]);
    expect(() => validateWorkspace(JSON.parse(JSON.stringify({ ...w, blocks: { ...blocksOf(w), trayEvents: [{ id: "x", taskId: "t1", blockId: "z-admin", date: TODAY, reason: "missed", at: AT }] } })))).toThrow();
  });
});
