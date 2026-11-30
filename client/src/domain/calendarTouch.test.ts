import { describe, expect, it } from "vitest";
import {
  draggedSlot,
  edgeScrollStep,
  hourLabel,
  scrollForThumb,
  snapToQuarter,
  stripNeeded,
  THUMB_MIN_PX,
  thumbGeometry,
} from "./calendarTouch";

describe("calendar on a phone", () => {
  it("snaps moves to 15 minutes, keeping the length", () => {
    expect(snapToQuarter(607)).toBe(600);
    expect(snapToQuarter(608)).toBe(615);
    // 4:00 pm, 90 min, dragged down 62 minutes' worth → 5:00 pm.
    expect(draggedSlot({ start: 960, minutes: 90 }, "move", 62, 1)).toEqual({ start: 1020, minutes: 90 });
    // An off-quarter start lands on a quarter.
    expect(draggedSlot({ start: 965, minutes: 30 }, "move", 0, 1).start).toBe(960);
    // Never before midnight or past the last quarter.
    expect(draggedSlot({ start: 30, minutes: 30 }, "move", -500, 1).start).toBe(0);
    expect(draggedSlot({ start: 1400, minutes: 30 }, "move", 500, 1).start).toBe(1425);
  });

  it("snaps a resize to a quarter-hour end, never under 15 minutes", () => {
    expect(draggedSlot({ start: 600, minutes: 60 }, "resize", 20, 1)).toEqual({ start: 600, minutes: 75 });
    expect(draggedSlot({ start: 600, minutes: 60 }, "resize", -300, 1).minutes).toBe(15);
  });

  it("scrolls at the edges only, faster nearer the edge, not over the Moving bar", () => {
    expect(edgeScrollStep(400, 100, 700)).toBe(0);
    expect(edgeScrollStep(110, 100, 700)).toBeLessThan(0);
    expect(edgeScrollStep(101, 100, 700)).toBeLessThan(edgeScrollStep(150, 100, 700));
    expect(edgeScrollStep(690, 100, 700)).toBeGreaterThan(0);
    expect(edgeScrollStep(800, 100, 700)).toBeGreaterThan(0);
    expect(edgeScrollStep(40, 100, 700)).toBe(0);
  });

  it("shows the strip only when the view is taller than its box", () => {
    expect(stripNeeded(500, 500)).toBe(false);
    expect(stripNeeded(520, 500)).toBe(false);
    expect(stripNeeded(1200, 500)).toBe(true);
  });

  it("places the thumb from the scroll position and back", () => {
    const top = thumbGeometry(0, 2000, 500, 500);
    expect(top).toEqual({ top: 0, height: 125 });
    const bottom = thumbGeometry(1500, 2000, 500, 500);
    expect(bottom.top).toBe(375);
    expect(scrollForThumb(375, 125, 500, 2000, 500)).toBe(1500);
    expect(scrollForThumb(-40, 125, 500, 2000, 500)).toBe(0);
    // Very long content still gets a thumb a thumb can find.
    expect(thumbGeometry(0, 100000, 500, 500).height).toBe(THUMB_MIN_PX);
  });

  it("labels the thumb with the hour", () => {
    expect(hourLabel(16 * 60)).toBe("4 pm");
    expect(hourLabel(11 * 60 + 30)).toBe("11 am");
    expect(hourLabel(12 * 60)).toBe("12 pm");
    expect(hourLabel(0)).toBe("12 am");
  });
});
