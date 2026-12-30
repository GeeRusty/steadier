import { describe, expect, it } from "vitest";
import { addStart, carryFrom, eventTask, lengthBetween } from "./calendarAdd";

const none = { title: "", date: null, time: null, minutes: null };

describe("Calendar's + : Task, Event, Block", () => {
  it("opens at the tapped time, or the next quarter hour today", () => {
    expect(addStart({ ...none, date: "2027-01-02", time: "14:00" }, "2026-12-30", 605)).toEqual({ date: "2027-01-02", start: 840, minutes: 60 });
    expect(addStart(none, "2026-12-30", 605)).toEqual({ date: "2026-12-30", start: 615, minutes: 60 });
    expect(addStart(none, "2026-12-30", 1435).start).toBe(1380);
  });

  it("saves an event as a booked task", () => {
    const t = eventTask(" Dentist ", "2027-01-02", "14:00", "14:45")!;
    expect(t.title).toBe("Dentist");
    expect(t.schedule).toMatchObject({ date: "2027-01-02", time: "14:00", minutes: 45, fixed: true, repeat: null });
    expect(t.state).not.toBe("done");
    expect(eventTask("", "2027-01-02", "14:00", "15:00")).toBeNull();
    expect(eventTask("Dentist", "2027-01-02", "14:00", "14:00")).toBeNull();
    expect(lengthBetween("22:00", "01:00")).toBe(180);
  });

  it("a time nobody chose doesn't turn into a booking when changing back to Task", () => {
    const opened = addStart(none, "2026-12-30", 605);
    expect(carryFrom(none, opened, { title: "Bins", date: "2026-12-30", start: "10:15", end: "11:15" })).toEqual({ ...none, title: "Bins" });
    expect(carryFrom(none, opened, { title: "Bins", date: "2026-12-30", start: "12:00", end: "12:30" })).toEqual({ title: "Bins", date: "2026-12-30", time: "12:00", minutes: 30 });
  });
});
