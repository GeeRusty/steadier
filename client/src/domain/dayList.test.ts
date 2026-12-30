import { describe, expect, it } from "vitest";
import { addBlock, EMPTY_BLOCKS } from "./blocks";
import { eventTask } from "./calendarAdd";
import { blockFor, dayList, spanText } from "./dayList";
import type { Task, Workspace } from "./types";

const DAY = "2026-12-30";
const AT = "2026-12-30T07:00:00+10:30";
const event = (id: string, title: string, start: string, end: string, date = DAY): Task => ({ ...eventTask(title, date, start, end)!, id });

function space(tasks: Task[], blocks: [string, string, string, number, string?][]): Workspace {
  let w = {
    version: 2, tasks, projects: [], focus: null, intention: null, imperatives: [], reviews: [],
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: AT, lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    blocks: EMPTY_BLOCKS,
  } as unknown as Workspace;
  for (const [id, name, start, minutes, date] of blocks) w = addBlock(w, { name, start, minutes, firstDate: date ?? DAY, repeat: [] } as never, id, AT);
  return w;
}

describe("the day under the barrels", () => {
  const work = event("work", "Set out work", "10:00", "12:00");
  const eve = event("eve", "Comwireit", "18:00", "19:00");
  const w = space([eve, work], [["ride", "Riding", "07:25", 95], ["plan", "Planning", "11:30", 120]]);

  it("puts the block on now first, its booking under it, and counts free time from now", () => {
    const l = dayList(w, w.tasks, DAY, DAY, 11 * 60 + 38, new Set(["work"]));
    expect(l.current?.block.block.name).toBe("Planning");
    expect(l.current?.tasks.map(t => t.title)).toEqual(["Set out work"]);
    expect(l.current?.free).toBe(90);
    expect(dayList(w, w.tasks, DAY, DAY, 12 * 60 + 30).current?.free).toBe(60);
  });

  it("keeps the rest in time order, with blocks counted as busy in the gaps", () => {
    const l = dayList(w, w.tasks, DAY, DAY, 11 * 60 + 38);
    expect(l.past).toMatchObject([{ kind: "block", free: 95, state: "ended" }]);
    expect(l.ahead).toMatchObject([{ kind: "free", start: 810, end: 1080 }, { kind: "task", start: 1080 }]);
  });

  it("never shows a running booking twice when it isn't in the block that's on", () => {
    const l = dayList(w, w.tasks, DAY, DAY, 11 * 60, new Set(["work"]));
    expect(l.current).toBeNull();
    expect(JSON.stringify([l.past, l.ahead])).not.toContain("Set out work");
  });

  it("shows another day whole: no now, no gaps in the past, undated-by-clock tasks kept", () => {
    const loose = { ...event("l", "Ring Di", "09:00", "09:30", "2026-12-25") };
    loose.schedule = { ...loose.schedule, time: null, fixed: false } as Task["schedule"];
    const x = space([loose], [["d", "Drive", "11:51", 54, "2026-12-25"]]);
    const l = dayList(x, x.tasks, "2026-12-25", DAY, 700);
    expect(l.current).toBeNull();
    expect(l.past).toHaveLength(1);
    expect(l.ahead).toEqual([]);
    expect(l.anyTime.map(t => t.title)).toEqual(["Ring Di"]);
    expect(dayList(x, [], "2026-12-31", DAY, 700).ahead).toMatchObject([{ kind: "free", start: 480, end: 1080 }]);
  });

  it("lists a block's waiting task under it, with no time", () => {
    const t = { ...event("tray", "Emails", "09:00", "09:30"), zoneId: "plan" } as Task;
    t.schedule = { ...t.schedule, date: null, time: null, fixed: false } as Task["schedule"];
    const x = { ...w, tasks: [t] };
    expect(dayList(x, x.tasks, DAY, DAY, 700).current?.tasks).toMatchObject([{ title: "Emails", start: null }]);
  });

  it("picks the block sharing the most time, and none when they only touch", () => {
    const l = dayList(w, [], DAY, "2026-12-29", 0);
    const blocks = [...l.past, ...l.ahead].flatMap(e => (e.kind === "block" ? [e.block] : []));
    expect(blockFor(530, 720, blocks)?.block.name).toBe("Planning");
    expect(blockFor(540, 690, blocks)).toBeNull();
  });

  it("writes times short", () => {
    expect(spanText(445, 540)).toBe("7:25–9am");
    expect(spanText(690, 810)).toBe("11:30am–1:30pm");
  });
});
