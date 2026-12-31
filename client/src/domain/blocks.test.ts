import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { exportBackup, parseBackup, validateWorkspace } from "./transfer";
import {
  addBlock,
  addNote,
  applyPhoneSync,
  blocksForAI,
  blocksOf,
  clashText,
  cuesFor,
  currentBlock,
  dayBlocks,
  deleteBlock,
  doneMinutes,
  doneText,
  endNow,
  markDone,
  extendToday,
  headsUpShift,
  lastNote,
  overlapWarning,
  parsePhoneSync,
  phaseOf,
  phoneStatusLine,
  pruneCueEvents,
  recentNames,
  skipToday,
  slideRest,
  tickStep,
  updateBlock,
  validateBlocks,
  weekDoneWords,
  weekNotes,
  type BlockNote,
} from "./blocks";
import { adelaideToInstant } from "./time";
import type { Task, Workspace } from "./types";

const AT = "2026-12-24T09:00:00+10:30";
const TODAY = "2026-12-24"; // a Thursday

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

const at = (date: string, time: string) => adelaideToInstant(date, time).getTime();
const mins = (h: number, m = 0) => h * 60 + m;

function threeBlocks(): Workspace {
  let w = ws();
  w = addBlock(w, { name: "Work", start: "09:00", minutes: 180, repeat: [1, 2, 3, 4, 5], firstDate: "2026-12-01" }, "b-work", AT);
  w = addBlock(w, { name: "Rest", start: "12:00", minutes: 60, repeat: [1, 2, 3, 4, 5], firstDate: "2026-12-01" }, "b-rest", AT);
  w = addBlock(w, { name: "Home", start: "15:00", minutes: 90, firstDate: TODAY }, "b-home", AT);
  return w;
}

function note(id: string, blockId: string, text: string, createdAt = AT): BlockNote {
  return { id, blockId, date: TODAY, text, source: "voice", createdAt, clearedAt: null };
}

describe("blocks: a day", () => {
  it("lists the day's blocks by time; a one-off shows only on its day; weekends skip weekday blocks", () => {
    const w = threeBlocks();
    expect(dayBlocks(blocksOf(w), TODAY).map(b => b.block.name)).toEqual(["Work", "Rest", "Home"]);
    expect(dayBlocks(blocksOf(w), "2026-12-25").map(b => b.block.name)).toEqual(["Work", "Rest"]);
    expect(dayBlocks(blocksOf(w), "2026-12-26")).toEqual([]); // Saturday
  });

  it("a block is coming, on or past: never missed or overdue, and never done unless you tap it", () => {
    const [work] = dayBlocks(blocksOf(threeBlocks()), TODAY);
    expect(phaseOf(work, mins(8))).toBe("coming");
    expect(phaseOf(work, mins(10))).toBe("on");
    expect(phaseOf(work, mins(12))).toBe("past");
    expect(JSON.stringify(blocksOf(threeBlocks()))).not.toMatch(/done|missed|overdue|completion/i);
  });

  it("overlaps save with a warning; the one that started last is current", () => {
    let w = threeBlocks();
    expect(overlapWarning(blocksOf(w), TODAY, { start: mins(11, 30), end: mins(12, 30) })).toBe("Starts during Work (till 12 pm)");
    expect(overlapWarning(blocksOf(w), TODAY, { start: mins(14), end: mins(15, 30) })).toBe("Runs into Home at 3 pm");
    w = addBlock(w, { name: "Call", start: "10:00", minutes: 30, firstDate: TODAY }, "b-call", AT);
    expect(currentBlock(dayBlocks(blocksOf(w), TODAY), mins(10, 10))?.block.name).toBe("Call");
  });

  it("Just today writes a day change; Every time edits the block", () => {
    let w = threeBlocks();
    w = updateBlock(w, "b-work", { start: "09:30" }, "today", TODAY, AT);
    expect(dayBlocks(blocksOf(w), TODAY)[0].start).toBe(mins(9, 30));
    expect(dayBlocks(blocksOf(w), "2026-12-25")[0].start).toBe(mins(9));
    w = updateBlock(w, "b-work", { start: "08:00" }, "every", TODAY, AT);
    expect(dayBlocks(blocksOf(w), TODAY)[0].start).toBe(mins(8));
    expect(blocksOf(w).days).toEqual([]);
  });

  it("skip today, tick steps, recent names", () => {
    let w = threeBlocks();
    w = skipToday(w, "b-rest", TODAY);
    expect(dayBlocks(blocksOf(w), TODAY).map(b => b.block.name)).toEqual(["Work", "Home"]);
    w = updateBlock(w, "b-home", { steps: ["Unpack", "Wash up"] }, "every", TODAY, AT);
    w = tickStep(w, "b-home", TODAY, 1);
    expect(dayBlocks(blocksOf(w), TODAY).find(b => b.block.id === "b-home")?.ticks).toEqual([1]);
    expect(recentNames(blocksOf(w)).slice(0, 3)).toContain("Home");
  });

  it("deleting a block with notes retires it and keeps the notes", () => {
    let w = addNote(threeBlocks(), note("n1", "b-work", "first coat done"));
    const out = deleteBlock(w, "b-work", "2026-12-24T18:00:00+10:30");
    expect(out.retired).toBe(true);
    expect(blocksOf(out.workspace).notes).toHaveLength(1);
    expect(dayBlocks(blocksOf(out.workspace), "2026-12-25").map(b => b.block.name)).toEqual(["Rest"]);
    w = deleteBlock(out.workspace, "b-rest", AT).workspace;
    expect(blocksOf(w).blocks.map(b => b.id)).toEqual(["b-work", "b-home"]);
  });
});

describe("blocks: slide the rest", () => {
  it("moves only blocks that haven't started; booked tasks stay and the clash is named", () => {
    const task = createTask({ title: "Dentist", id: "t1" });
    task.schedule = { ...task.schedule, date: TODAY, time: "13:20", minutes: 30, fixed: true };
    let w = threeBlocks();
    w = { ...w, tasks: [task] };
    const out = slideRest(w, TODAY, mins(10), 30);
    expect(out.moved).toEqual(["b-rest", "b-home"]);
    const day = dayBlocks(blocksOf(out.workspace), TODAY);
    expect(day.map(b => b.start)).toEqual([mins(9), mins(12, 30), mins(15, 30)]);
    expect(out.workspace.tasks[0].schedule.time).toBe("13:20");
    expect(clashText(out.clashes)).toMatch(/^Rest now runs into Dentist at 1:20 pm\./);
    // The repeating block itself is untouched.
    expect(blocksOf(out.workspace).blocks.find(b => b.id === "b-rest")?.start).toBe("12:00");
  });

  it("start from now keeps the gaps", () => {
    const out = slideRest(threeBlocks(), TODAY, mins(12, 20), "now");
    expect(dayBlocks(blocksOf(out.workspace), TODAY).map(b => b.start)).toEqual([mins(9), mins(12), mins(12, 20)]); // Rest had started; Home starts now
  });

  it("10 more and Stop now change today's end only", () => {
    let w = extendToday(threeBlocks(), "b-work", TODAY, 10);
    expect(dayBlocks(blocksOf(w), TODAY)[0].end).toBe(mins(12, 10));
    w = endNow(w, "b-work", TODAY, mins(11));
    expect(dayBlocks(blocksOf(w), TODAY)[0].end).toBe(mins(11));
    expect(dayBlocks(blocksOf(w), "2026-12-25")[0].end).toBe(mins(12));
  });
});

describe("blocks: notes", () => {
  it("the note played is the last saved for that block; synced twice it lands once", () => {
    let w = addNote(threeBlocks(), note("n1", "b-work", "first coat", "2026-12-23T12:00:00+10:30"));
    w = addNote(w, note("n2", "b-work", "second coat next", "2026-12-24T12:00:00+10:30"));
    w = addNote(w, note("n2", "b-work", "second coat next", "2026-12-24T12:00:00+10:30"));
    expect(blocksOf(w).notes).toHaveLength(2);
    expect(lastNote(blocksOf(w), "b-work")?.text).toBe("second coat next");
    expect(lastNote(blocksOf(w), "b-rest")).toBeNull();
    expect(weekNotes(blocksOf(w), TODAY).map(n => n.text)).toEqual(["first coat", "second coat next"]);
  });

  it("notes stay private from AI unless shared; cue events never go", () => {
    const w = addNote(threeBlocks(), note("n1", "b-work", "private"));
    expect(blocksForAI(blocksOf(w))?.notes).toEqual([]);
    expect(blocksForAI({ ...blocksOf(w), shareNotesWithAI: true })?.notes).toHaveLength(1);
  });
});

describe("blocks: cues", () => {
  const from = at(TODAY, "06:00");

  it("heads-up, stop and start for each block; Stop and Start exact", () => {
    const cues = cuesFor(threeBlocks(), from, 12);
    const work = cues.filter(c => c.blockId === "b-work" && c.date === TODAY);
    expect(work.map(c => c.kind)).toEqual(["start", "heads-up", "stop"]);
    expect(work[0].at).toBe(at(TODAY, "09:00"));
    expect(work[1].at).toBe(at(TODAY, "11:50"));
    expect(work[1].text).toBe("Work ends in 10 minutes. Next, Rest at 12pm.");
    expect(work[2].at).toBe(at(TODAY, "12:00"));
    expect(work[2].text).toBe("Work's finished. Where are you up to?");
  });

  it("back to back: Start waits for the note, at most 2 minutes", () => {
    const rest = cuesFor(threeBlocks(), from, 12).find(c => c.id === `b-rest:${TODAY}:start`)!;
    expect(rest.at).toBe(at(TODAY, "12:02"));
    expect(rest.afterStop).toBe("b-work");
    const home = cuesFor(threeBlocks(), from, 12).find(c => c.id === `b-home:${TODAY}:start`)!;
    expect(home.afterStop).toBeNull();
  });

  it("no heads-up in a block under 20 minutes; varied heads-up only ever earlier", () => {
    let w = addBlock(ws(), { name: "Tea", start: "10:00", minutes: 15, firstDate: TODAY }, "b-tea", AT);
    expect(cuesFor(w, from, 12).map(c => c.kind)).toEqual(["start", "stop"]);
    w = addBlock(ws(), { name: "Work", start: "09:00", minutes: 60, firstDate: TODAY, cues: { vary: true } }, "b-v", AT);
    const shift = headsUpShift("b-v", TODAY, true);
    expect(shift).toBeGreaterThanOrEqual(0);
    expect(shift).toBeLessThanOrEqual(3);
    const hu = cuesFor(w, from, 12).find(c => c.kind === "heads-up")!;
    expect(hu.at).toBe(at(TODAY, "09:50") - shift * 60_000);
    expect(cuesFor(w, from, 12).find(c => c.kind === "stop")!.at).toBe(at(TODAY, "10:00"));
  });

  it("time left every 15 min up to an hour, never on top of the heads-up", () => {
    const w = addBlock(ws(), { name: "Work", start: "09:00", minutes: 60, firstDate: TODAY, cues: { timeLeft: true } }, "b", AT);
    const left = cuesFor(w, from, 12).filter(c => c.kind === "time-left");
    expect(left.map(c => c.text)).toEqual(["Work. 45 minutes left.", "Work. 30 minutes left.", "Work. 15 minutes left."]);
  });

  it("quiet hours drop cues unless the block cues anyway", () => {
    let w = addBlock(ws(), { name: "Late", start: "22:30", minutes: 30, firstDate: TODAY }, "b", AT);
    expect(cuesFor(w, from, 24)).toEqual([]);
    w = updateBlock(w, "b", { cues: { ignoreQuiet: true } }, "every", TODAY, AT);
    expect(cuesFor(w, from, 24).map(c => c.kind)).toEqual(["start", "heads-up", "stop"]);
  });

  it("a cue within 2 minutes of a task's own reminder joins it", () => {
    const task = createTask({ title: "Ring the plumber", id: "t1" });
    task.schedule = { ...task.schedule, date: TODAY, time: "12:00", minutes: 15, fixed: true, reminders: [{ id: "r", minutesBefore: 0, anchor: "slot" }] };
    const w = { ...threeBlocks(), tasks: [task] };
    const stop = cuesFor(w, from, 12).find(c => c.id === `b-work:${TODAY}:stop`)!;
    expect(stop.joined).toBe("Ring the plumber");
  });

  it("times hold when daylight saving ends (5 Apr 2026: 9 am is still 9 am)", () => {
    const w = addBlock(ws(), { name: "Work", start: "09:00", minutes: 60, repeat: [0, 1, 2, 3, 4, 5, 6], firstDate: "2026-04-01" }, "b", AT);
    const before = cuesFor(w, at("2026-04-04", "06:00"), 6).find(c => c.kind === "start")!;
    const after = cuesFor(w, at("2026-04-05", "06:00"), 6).find(c => c.kind === "start")!;
    const clock = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Adelaide", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
    expect(clock(before.at)).toBe("09:00");
    expect(clock(after.at)).toBe("09:00");
    expect(after.at - before.at).toBe(25 * 3_600_000);
  });
});

describe("blocks: the phone", () => {
  it("applies notes, taps and cue answers once; old events go after 90 days", () => {
    const sync = parsePhoneSync({
      notes: [note("n1", "b-work", "sanded the door")],
      events: [{ id: "e1", blockId: "b-work", date: TODAY, kind: "stop", dueAt: "2026-12-24T12:00:00+10:30", firedAt: "2026-12-24T12:00:05+10:30", response: "none" }],
      actions: [{ kind: "extend", blockId: "b-work", date: TODAY, minutes: 10, minute: mins(11, 50) }],
      status: { cuesOn: true, reason: null, nextCueAt: "2026-12-24T11:50:00+10:30" },
    });
    const now = new Date("2026-12-24T01:00:00Z"); // 11:30 in Adelaide
    let w = applyPhoneSync(threeBlocks(), sync, now, TODAY).workspace;
    w = applyPhoneSync(w, { ...sync, actions: [], events: [{ ...sync.events[0], response: "answered" }] }, now, TODAY).workspace;
    const store = blocksOf(w);
    expect(store.notes).toHaveLength(1);
    expect(store.cueEvents.map(e => e.response)).toEqual(["answered"]);
    expect(dayBlocks(store, TODAY)[0].end).toBe(mins(12, 10));
    expect(phoneStatusLine(store, now)).toEqual({ on: true, text: "Cues are on, next at 11:50 am." });
    expect(pruneCueEvents(store, "2027-04-01").cueEvents).toEqual([]);
  });

  it("refuses anything odd from the phone", () => {
    expect(() => parsePhoneSync({ notes: [{ id: "x" }] })).toThrow();
    expect(() => parsePhoneSync({ actions: [{ kind: "delete", date: TODAY, minute: 1 }] })).toThrow();
  });

  it("says plainly when cues are off", () => {
    expect(phoneStatusLine({ ...blocksOf(threeBlocks()), phone: { cuesOn: false, reason: "allow Alarms & reminders", nextCueAt: null, reportedAt: "2026-12-24T09:00:00+10:30" } }, new Date()).text).toBe(
      "Cues are off: allow Alarms & reminders."
    );
  });
});

describe("blocks: saving", () => {
  it("survives a full backup and restore, and validation refuses junk", () => {
    const w = addNote(threeBlocks(), note("n1", "b-work", "first coat"));
    const restored = parseBackup(exportBackup(w));
    expect(blocksOf(restored).notes.map(n => n.text)).toEqual(["first coat"]);
    expect(() => validateBlocks({ blocks: [{ id: "x" }], days: [], notes: [], cueEvents: [] })).toThrow();
    expect(validateWorkspace(JSON.parse(JSON.stringify(w))).blocks?.blocks).toHaveLength(3);
  });

  it("a deleted linked task clears the link and nothing else", () => {
    const task = createTask({ title: "Paint door", id: "t1" });
    let w = addBlock({ ...ws(), tasks: [task] }, { name: "Work", start: "09:00", minutes: 60, firstDate: TODAY, linkedTaskId: "t1" }, "b", AT);
    w = validateWorkspace(JSON.parse(JSON.stringify({ ...w, tasks: [] })));
    expect(blocksOf(w).blocks[0].linkedTaskId).toBeNull();
  });
});

describe("blocks: lock-screen slide undo", () => {
  it("a slide from the phone and its Undo put the blocks back", () => {
    const sync = parsePhoneSync({ actions: [{ kind: "slide", date: TODAY, minutes: 15, minute: mins(10) }] });
    const now = new Date("2026-12-24T00:00:00Z");
    let w = applyPhoneSync(threeBlocks(), sync, now, TODAY).workspace;
    expect(dayBlocks(blocksOf(w), TODAY).map(b => b.start)).toEqual([mins(9), mins(12, 15), mins(15, 15)]);
    w = applyPhoneSync(w, parsePhoneSync({ actions: [{ kind: "slide", date: TODAY, minutes: -15, minute: mins(10, 1) }] }), now, TODAY).workspace;
    expect(dayBlocks(blocksOf(w), TODAY).map(b => b.start)).toEqual([mins(9), mins(12), mins(15)]);
    expect(() => parsePhoneSync({ actions: [{ kind: "extend", blockId: "b", date: TODAY, minutes: -5, minute: 1 }] })).toThrow();
  });
});

describe("blocks: done and reward", () => {
  it("Done ends a running block, keeps its reward, and says it plainly", () => {
    let w = updateBlock(threeBlocks(), "b-work", { reward: "  coffee  " }, "every", TODAY, AT);
    expect(blocksOf(w).blocks[0].reward).toBe("coffee");
    w = markDone(w, "b-work", TODAY, mins(10, 5), AT);
    const work = dayBlocks(blocksOf(w), TODAY)[0];
    expect(work.done).toBe(true);
    expect(work.end).toBe(mins(10, 5));
    expect(doneText("Work", doneMinutes(work, mins(10, 5)), "coffee")).toBe("Work done. 65 minutes on it. Your reward: coffee.");
    expect(doneText("Rest", 60, undefined)).toBe("Rest done. 1 hour on it.");
    // Tapped twice: once. Not done takes it back and leaves the time alone.
    expect(markDone(w, "b-work", TODAY, mins(10, 6), AT)).toBe(w);
    const undone = markDone(w, "b-work", TODAY, mins(10, 6), AT, false);
    expect(dayBlocks(blocksOf(undone), TODAY)[0].done).toBe(false);
    expect(dayBlocks(blocksOf(undone), TODAY)[0].end).toBe(mins(10, 5));
    // Clearing the reward removes it.
    expect(blocksOf(updateBlock(w, "b-work", { reward: "" }, "every", TODAY, AT)).blocks[0].reward).toBeUndefined();
  });

  it("done survives moving the block, a backup and the phone; untapped blocks show nothing", () => {
    let w = markDone(threeBlocks(), "b-rest", TODAY, mins(13), AT);
    w = updateBlock(w, "b-rest", { start: "12:30", minutes: 60 }, "every", TODAY, AT);
    expect(dayBlocks(blocksOf(w), TODAY).find(b => b.block.id === "b-rest")?.done).toBe(true);
    const restored = parseBackup(exportBackup(w));
    expect(dayBlocks(blocksOf(restored), TODAY).find(b => b.block.id === "b-rest")?.done).toBe(true);
    expect(weekDoneWords(blocksOf(w), TODAY)).toBe("Done: Rest (Thu).");
    expect(weekDoneWords(blocksOf(threeBlocks()), TODAY)).toBeNull();

    const sync = parsePhoneSync({ actions: [{ kind: "done", blockId: "b-work", date: TODAY, minute: mins(11) }] });
    const phone = applyPhoneSync(threeBlocks(), sync, new Date("2026-12-24T00:30:00Z"), TODAY).workspace;
    const work = dayBlocks(blocksOf(phone), TODAY)[0];
    expect([work.done, work.end]).toEqual([true, mins(11)]);
    expect(() => validateBlocks({ ...blocksOf(w), blocks: [{ ...blocksOf(w).blocks[0], reward: "x".repeat(61) }] })).toThrow();
  });
});
