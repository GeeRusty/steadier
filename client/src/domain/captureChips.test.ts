import { describe, expect, it } from "vitest";
import {
  applyWhen,
  cutExtras,
  matchHomeTag,
  nextChip,
  protect,
  suggestWhy,
  toggleAt,
  understoodSpans,
  unparsedSpans,
} from "./captureChips";
import { parseQuickAdd, scheduleFromQuickParse } from "./quickParse";
import { createTask } from "./engine";
import type { Place, Project } from "./types";
import type { Imperative } from "./compass";

const TODAY = "2026-12-28";
const project = (id: string, title: string) => ({ id, title, status: "active", purpose: "" }) as unknown as Project;
const imperative = (id: string, title: string) => ({ id, title, status: "active" }) as unknown as Imperative;
const place = (id: string, name: string) => ({ id, name, address: "", lat: 0, lng: 0, radius: 100 }) as Place;
const homes = { projects: [project("p1", "Comwireit business"), project("p2", "Kingston shack")], imperatives: [imperative("i1", "Health")] };

describe("capture chips: reading the line", () => {
  it("highlights the understood words and leaves the title", () => {
    const raw = "Call Sam tomorrow 3pm for 30 min remind me 15 min before";
    const q = parseQuickAdd(raw, TODAY, 600);
    expect(q.title).toBe("Call Sam");
    expect(q.fixed).toBe(true);
    const spans = understoodSpans(raw, q.title);
    expect(spans.map(s => raw.slice(s.start, s.end))).toEqual(["tomorrow 3pm", "for 30 min", "remind me 15 min before"]);
  });

  it("a tapped phrase stays as words, and a second tap reads it again", () => {
    const raw = "Read Monday mail";
    const q = parseQuickAdd(raw, TODAY, 600);
    const spans = understoodSpans(raw, q.title);
    const kept = toggleAt(raw, raw.indexOf("Monday") + 2, spans, [])!;
    expect(kept).toEqual(["Monday"]);
    const p = protect(raw, kept);
    const again = parseQuickAdd(p.text, TODAY, 600);
    expect(again.date).toBeNull();
    expect(p.restore(again.title)).toBe("Read Monday mail");
    expect(unparsedSpans(raw, kept)).toEqual([{ start: 5, end: 11 }]);
    expect(toggleAt(raw, 7, [], kept)).toEqual([]);
  });

  it("'at <saved place>' fills Where and '#<home>' fills Why", () => {
    const out = cutExtras("Fix gutter at Comwire #kingston", [place("pl1", "Comwire")], homes);
    expect(out.placeId).toBe("pl1");
    expect(out.why).toEqual({ kind: "project", id: "p2" });
    expect(out.text.trim()).toBe("Fix gutter");
    // "at noon" is not a place
    expect(cutExtras("Lunch at noon", [place("pl1", "Comwire")], homes).placeId).toBeNull();
    expect(matchHomeTag("lifeadmin", homes)).toEqual({ kind: "catch-all", catchAll: "life-admin" });
    expect(matchHomeTag("health", homes)).toEqual({ kind: "imperative", id: "i1" });
    expect(matchHomeTag("zz", homes)).toBeNull();
  });

  it("suggests one Why only when it is clear", () => {
    expect(suggestWhy("Quote for Comwireit windows", [], homes)).toEqual({ kind: "project", id: "p1" });
    expect(suggestWhy("Buy milk", [], homes)).toBeNull();
    const past = { ...createTask({ title: "Paint the shack deck" }), projectId: "p2" };
    expect(suggestWhy("Shack deck screws", [past], { ...homes, projects: [project("p2", "Kingston")] })).toEqual({ kind: "project", id: "p2" });
  });

  it("timing words never become the title", () => {
    expect(parseQuickAdd("tomorrow at 5:00pm", TODAY, 600).title).toBe("");
  });
});

describe("capture chips: When picker and Next", () => {
  it("lays picks over what was typed; a time means booked", () => {
    const base = scheduleFromQuickParse(parseQuickAdd("Call Sam", TODAY, 600));
    const s = applyWhen(base, { date: "2026-12-30", time: "15:00", minutes: 30, remind: 15 }, TODAY, 600);
    expect(s).toMatchObject({ date: "2026-12-30", time: "15:00", minutes: 30, fixed: true });
    expect(s.reminders).toEqual([{ id: "rem-1", minutesBefore: 15, anchor: "slot" }]);
    const anytime = applyWhen(s, { date: null }, TODAY, 600);
    expect(anytime).toMatchObject({ date: null, time: null, fixed: false });
    expect(anytime.reminders).toEqual([]);
    const dayOnly = applyWhen(base, { date: TODAY }, TODAY, 600);
    expect(dayOnly.fixed).toBe(false);
    const weekly = applyWhen(base, { repeat: "weekly" }, TODAY, 600);
    expect(weekly.repeat?.freq).toBe("weekly");
    expect(weekly.date).toBe(TODAY);
  });

  it("Next walks When, Where, Why, More, then back to the row", () => {
    expect(nextChip(null)).toBe("when");
    expect(nextChip("when")).toBe("where");
    expect(nextChip("why")).toBe("more");
    expect(nextChip("more")).toBeNull();
  });
});
