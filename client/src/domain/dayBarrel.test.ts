import { describe, expect, it } from "vitest";
import {
  barrelDates,
  barrelWeeks,
  bookedMinutes,
  bookedText,
  captureAtDayText,
  dayTitle,
  freeGaps,
  mondayOf,
  monthCells,
  shortDay,
  weekDates,
  weekLabel,
} from "./dayBarrel";
import { parseQuickAdd } from "./quickParse";

describe("day barrel dates", () => {
  it("names days with the weekday (1 Dec 2026 is a Tuesday)", () => {
    expect(shortDay("2026-12-01")).toBe("Tue 1");
    expect(dayTitle("2026-11-30")).toBe("Mon 30 Nov");
  });

  it("weeks start on Monday", () => {
    expect(mondayOf("2026-12-01")).toBe("2026-11-30");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(weekDates("2026-12-03")).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
    expect(weekLabel("2026-11-30", "2026-12-01")).toBe("This week");
    expect(weekLabel("2026-12-07", "2026-12-01")).toBe("7 Dec");
  });

  it("covers four weeks back and about twelve ahead", () => {
    const dates = barrelDates("2026-12-01");
    expect(dates[0]).toBe("2026-11-03");
    expect(dates).toContain("2026-12-01");
    expect(dates.at(-1)).toBe("2027-02-22");
    expect(barrelWeeks(dates)[0]).toBe("2026-11-02");
  });

  it("lays out a month in whole Monday-first weeks", () => {
    const cells = monthCells("2026-12-15");
    expect(cells[0]).toBe("2026-11-30");
    expect(cells.at(-1)).toBe("2027-01-03");
    expect(cells.length % 7).toBe(0);
    expect(cells).toHaveLength(35);
  });
});

describe("day barrel bookings", () => {
  it("finds free gaps of an hour or more", () => {
    const items = [
      { start: 9 * 60 + 30, end: 10 * 60 },
      { start: 12 * 60, end: 14 * 60 },
    ];
    expect(freeGaps(items, 8 * 60, 18 * 60)).toEqual([
      { start: 8 * 60, minutes: 90 },
      { start: 10 * 60, minutes: 120 },
      { start: 14 * 60, minutes: 240 },
    ]);
    expect(freeGaps([], 8 * 60, 18 * 60)).toEqual([{ start: 8 * 60, minutes: 600 }]);
    expect(freeGaps([{ start: 8 * 60 + 30, end: 17 * 60 + 30 }], 8 * 60, 18 * 60)).toEqual([]);
  });

  it("counts booked time once where bookings overlap", () => {
    expect(bookedMinutes([{ start: 60, end: 180 }, { start: 120, end: 240 }])).toBe(180);
    expect(bookedText(210)).toBe("3h 30");
    expect(bookedText(45)).toBe("45m");
    expect(bookedText(0)).toBe("free");
  });

  it("+ Add text names the day so capture books it there", () => {
    expect(captureAtDayText("2026-12-01", "2026-12-01", 16 * 60 + 40)).toBe("today at 4:40pm ");
    expect(captureAtDayText("2026-12-02", "2026-12-01", 9 * 60)).toBe("tomorrow at 9:00am ");
    const text = captureAtDayText("2026-12-08", "2026-12-01", 14 * 60);
    expect(text).toBe("8 Dec 2026 at 2:00pm ");
    const parsed = parseQuickAdd(`${text}call Sam`, "2026-12-01");
    expect(parsed.date).toBe("2026-12-08");
    expect(parsed.time).toBe("14:00");
  });
});
