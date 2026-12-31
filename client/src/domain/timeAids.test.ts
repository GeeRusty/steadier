import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { addBlock, applyPhoneSync, blocksOf, blocksSnapshot, cuesFor, extendToday, markDone, parsePhoneSync } from "./blocks";
import { headsUpNow, wrapToTray, wrapUps } from "./blockAids";
import { iconChoices, setTaskIcon } from "./taskIcon";
import { aidSettings, DEFAULT_AIDS, downgradeAids, FIVE_FORGET_MS, FIVE_MS, fiveNow, isQuiet, setAid, setTaskQuiet, startFive, stopFive } from "./timeAids";
import { adelaideToInstant } from "./time";
import { buildCalendar } from "./calendarModel";
import { validateWorkspace } from "./transfer";
import { setTaskZone } from "./zones";
import type { Task, Workspace } from "./types";

const AT = "2026-12-31T08:00:00+10:30";
const DAY = "2026-12-31";
const at = (time: string) => adelaideToInstant(DAY, time).getTime();
const m = (h: number, min = 0) => h * 60 + min;

function ws(tasks: Task[] = []): Workspace {
  return {
    version: 2, tasks, projects: [], focus: null, intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: AT, lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [], reviews: [], goals: [],
  };
}
function booked(id: string, title: string, time: string, minutes: number, fixed = true): Task {
  const t = createTask({ id, title });
  return { ...t, schedule: { ...t.schedule, date: DAY, time, minutes, fixed } };
}
/** Planning 9–11, Comwireit booked at 6pm. */
const planning = (tasks: Task[] = [booked("com", "Comwireit", "18:00", 60)]) =>
  addBlock(ws(tasks), { name: "Planning", start: "09:00", minutes: 120, firstDate: DAY }, "plan", AT);
const cue = (w: Workspace, kind: string) => cuesFor(w, at("08:00"), 6).find(c => c.kind === kind)!;

describe("switches", () => {
  it("everything on except the spoken heads-up, and each switch on its own", () => {
    expect(aidSettings(ws())).toEqual(DEFAULT_AIDS);
    expect(DEFAULT_AIDS.spokenHeadsUp).toBe(false);
    const w = setAid(setAid(ws(), "pie", false), "startChime", false);
    expect(aidSettings(w)).toEqual({ ...DEFAULT_AIDS, pie: false, startChime: false });
  });

  it("chimes follow their switches; the heads-up is spoken only when on", () => {
    const w = planning();
    expect([cue(w, "start").sound, cue(w, "stop").sound, cue(w, "heads-up").spoken]).toEqual([true, true, false]);
    expect(cue(w, "heads-up").text).toBe("Planning ends in 10 minutes. Next, Comwireit at 6pm.");
    expect(cue(setAid(w, "startChime", false), "start").sound).toBe(false);
    expect(cue(setAid(w, "startChime", false), "stop").sound).toBe(true);
    expect(cue(setAid(w, "spokenHeadsUp", true), "heads-up").spoken).toBe(true);
    expect(cuesFor(setAid(w, "headsUp", false), at("08:00"), 6).map(c => c.kind)).toEqual(["start", "stop"]);
  });
});

describe("quiet bookings", () => {
  it("cues during one show without a sound; after it they ring", () => {
    const quiet = setTaskQuiet(booked("q", "Funeral", "08:30", 60), true, AT);
    const w = planning([quiet]);
    expect(cue(w, "start")).toMatchObject({ silent: true, spoken: false, strength: "gentle" });
    expect(cue(w, "stop").silent).toBe(false);
    expect(isQuiet(w, new Date(at("09:00")))).toBe(true);
    expect(isQuiet(w, new Date(at("09:30")))).toBe(false);
    expect(isQuiet(w, new Date(at("23:00")))).toBe(true); // quiet hours overnight
  });
});

describe("Just 5 min", () => {
  it("runs 5 minutes, waits for an answer, and never touches the focus timer", () => {
    const now = at("09:00");
    const w = startFive(planning(), "com", now);
    expect(w.focus).toBeNull();
    expect(fiveNow(w, now + FIVE_MS - 1)?.ended).toBe(false);
    expect(fiveNow(w, now + FIVE_MS)?.ended).toBe(true);
    expect(fiveNow(w, now + FIVE_MS + FIVE_FORGET_MS + 1)).toBeNull();
    expect(stopFive(w).aids).toEqual({});
    expect(fiveNow({ ...w, tasks: w.tasks.map(t => ({ ...t, state: "done" as const })) }, now)).toBeNull();
    expect(startFive(w, "gone", now)).toBe(w);
  });

  it("the phone gets it only when its app knows it, and its Stop clears an ended one only", () => {
    const now = at("09:00");
    const w = startFive(planning(), "com", now);
    const kinds = (x: Workspace) => blocksSnapshot(x, new Date(now)).cues.map(c => c.kind);
    expect(kinds(w)).not.toContain("five");
    const status = { cuesOn: true, reason: null, nextCueAt: null, chimes: true };
    const v14 = applyPhoneSync(w, parsePhoneSync({ status }), new Date(now), DAY).workspace;
    expect(blocksOf(v14).phone?.chimes).toBe(true);
    const five = blocksSnapshot(v14, new Date(now)).cues.find(c => c.kind === "five")!;
    expect(five).toMatchObject({ at: now + FIVE_MS, text: "Comwireit", sound: true, silent: false });
    const stop = parsePhoneSync({ actions: [{ kind: "five-stop", date: DAY, minute: 545 }] });
    expect(applyPhoneSync(v14, stop, new Date(now + 1000), DAY).workspace.aids?.five).toBeDefined();
    expect(applyPhoneSync(v14, stop, new Date(now + FIVE_MS), DAY).workspace.aids?.five).toBeUndefined();
  });
});

describe("heads-up", () => {
  it("shows in the last 10 minutes with what's next; 10 more minutes makes a new one", () => {
    const w = planning();
    expect(headsUpNow(w, w.tasks, DAY, m(10, 49))).toBeNull();
    const up = headsUpNow(w, w.tasks, DAY, m(10, 50))!;
    expect(up.text).toBe("Planning ends in 10 min · next: Comwireit 6pm");
    const more = extendToday(w, "plan", DAY, 10);
    expect(headsUpNow(more, more.tasks, DAY, m(10, 50))).toBeNull();
    expect(headsUpNow(more, more.tasks, DAY, m(11, 5))!.key).not.toBe(up.key);
    expect(headsUpNow(w, w.tasks, DAY, m(11))).toBeNull();
    const off = setAid(w, "headsUp", false);
    expect(headsUpNow(off, off.tasks, DAY, m(10, 55))).toBeNull();
  });
});

describe("wrap-up", () => {
  const w = () => {
    // Placed from the tray: a time, not a booking.
    const placed = setTaskZone(booked("p", "Write the quote", "09:30", 30, false), "plan", AT);
    const fixed = booked("f", "Ring the plumber", "10:00", 15);
    const over = booked("o", "Long one", "10:30", 45);
    const waiting = setTaskZone(createTask({ id: "t", title: "Some day" }), "plan", AT);
    return planning([placed, fixed, over, waiting]);
  };

  it("lists what's still open after the end: not while it's on, not a task still running, not one never planned", () => {
    const x = w();
    expect(wrapUps(x, x.tasks, DAY, m(10, 59))).toEqual([]);
    expect(wrapUps(x, x.tasks, DAY, m(11))[0].tasks.map(t => [t.taskId, t.tray])).toEqual([["p", true], ["f", false]]);
    expect(wrapUps(x, x.tasks, DAY, m(11, 15))[0].tasks.map(t => t.taskId)).toEqual(["p", "f", "o"]);
    expect(wrapUps(x, x.tasks, DAY, m(11), "p")[0].tasks.map(t => t.taskId)).toEqual(["f"]);
    const focused = { ...x, focus: { taskId: "p", remaining: 60, duration: 600, running: false, updatedAt: at("09:30"), step: "" } } as Workspace;
    expect(wrapUps(focused, x.tasks, DAY, m(11))[0].tasks.map(t => t.taskId)).toEqual(["f"]);
    const off = setAid(x, "wrapUp", false);
    expect(wrapUps(off, off.tasks, DAY, m(12))).toEqual([]);
  });

  it("Done on the block brings it up early; Back to tray counts as Not now; gone after the last", () => {
    let x = markDone(w(), "plan", DAY, m(10, 20), AT);
    expect(wrapUps(x, x.tasks, DAY, m(10, 20))[0].tasks.map(t => t.taskId)).toEqual(["p", "f"]);
    x = wrapToTray(x, "p", "plan", DAY, AT, "e1");
    const p = x.tasks.find(t => t.id === "p")!;
    expect([p.zoneId, p.schedule.date, p.schedule.time, p.passOverCount]).toEqual(["plan", null, null, 1]);
    expect(wrapToTray(x, "f", "plan", DAY, AT, "e2")).toBe(x); // booked: no tray
    x = { ...x, tasks: x.tasks.map(t => (t.id === "f" ? { ...t, state: "done" as const, completedAt: AT } : t)) };
    expect(wrapUps(x, x.tasks, DAY, m(10, 40)).flatMap(u => u.tasks.map(t => t.taskId))).toEqual([]);
  });
});

describe("icons and saving", () => {
  it("an icon shows with the title on the Calendar, and used ones come first in the picker", () => {
    const t = setTaskIcon(booked("b", "Service the bike", "09:00", 30), "🚲", AT);
    expect(buildCalendar([t], [], [DAY], DAY)[0].timed[0].title).toBe("🚲 Service the bike");
    expect(iconChoices(ws([t]))[0]).toBe("🚲");
    expect(new Set(iconChoices(ws([t]))).size).toBe(iconChoices(ws([t])).length);
    expect("icon" in setTaskIcon(t, null, AT)).toBe(false);
  });

  it("saves and loads, refuses nonsense, and comes out cleanly for a rollback", () => {
    const t = setTaskQuiet(setTaskIcon(booked("b", "Bike", "09:00", 30), "🚲", AT), true, AT);
    const w = startFive(setAid(ws([t]), "pie", false), "b", at("09:00"));
    const back = validateWorkspace(JSON.parse(JSON.stringify(w)));
    expect(back.aids).toEqual(w.aids);
    expect([back.tasks[0].icon, back.tasks[0].quiet]).toEqual(["🚲", true]);
    expect(() => validateWorkspace({ ...w, aids: { settings: { pie: "yes" } } })).toThrow();
    expect(() => validateWorkspace({ ...w, aids: { score: 1 } })).toThrow();
    const old = downgradeAids(w);
    expect(old.changed).toBe(2);
    expect("aids" in old.workspace || "icon" in old.workspace.tasks[0] || "quiet" in old.workspace.tasks[0]).toBe(false);
  });
});
