import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../../server/steadier/validation";
import { createTask } from "../../domain/engine";
import { adelaideClock } from "../../domain/time";
import type { Task } from "../../domain/types";
import OverviewView, { type AttentionItem } from "./OverviewView";
import { dayRows } from "./DayDrum";
import { drumEntries } from "../../domain/dayDrum";
import { widgetSnapshot } from "../../domain/widget";

const noop = () => undefined;

function render(attention: AttentionItem[], tasks: Task[] = []) {
  const w = { ...emptyWorkspace(), tasks };
  return renderToStaticMarkup(
    <OverviewView
      workspace={w}
      tasks={tasks}
      attention={attention}
      onOpenAct={noop}
      nextThing={<p>Next thing card</p>}
      claudeRequests={null}
      held={[{ key: "held", label: "On hold", sub: "Paused by you for now", value: "15", onOpen: noop }]}
      why={[{ key: "compass", label: "Imperatives", value: "4 active", onOpen: noop }]}
      onCalendar={noop}
      onOpenTask={noop}
      onOpenProject={noop}
      onAllProjects={noop}
    />
  );
}

const row = (key: string, label: string, sub: string, count: number): AttentionItem => ({ key, label, sub, count, onOpen: noop });

describe("Overview (see)", () => {
  it("splits Needs attention like Today: Today items with reasons, then Tidy-up rows with plain names and subtitles", () => {
    const today = adelaideClock().date;
    const due = { ...createTask({ title: "Rego renewal" }, today), state: "ready" as const, deadline: today };
    const html = render(
      [
        row("review", "Still right?", "Tasks to check are still right", 13),
        row("linkcheck", "Not linked up", "Work not connected to an Imperative or Pillar", 8),
        row("weekly", "Weekly reset", "Due now · last done 9 days ago", 1),
        row("sort", "Not set up", "Tasks missing an action, a home or a first step", 0),
      ],
      [due]
    );
    expect(html).toContain("Today · things to act on now");
    expect(html).toContain("Rego renewal");
    expect(html).toContain("Due today");
    expect(html).toContain("Tidy-up · 22 when you have a moment");
    expect(html).toContain("Still right?");
    expect(html).toContain("Tasks to check are still right");
    expect(html).toContain("Due now · last done 9 days ago");
    // Zero rows are hidden.
    expect(html).not.toContain("Not set up");
    expect(html.indexOf("Today · things to act on now")).toBeLessThan(html.indexOf("Tidy-up"));
  });

  it("is quiet at zero, names its sections plainly, and keeps explanations behind the i", () => {
    const html = render([row("review", "Still right?", "Tasks to check are still right", 0)]);
    expect(html).toContain("Today · nothing to act on");
    expect(html).toContain("Tidy-up · nothing waiting");
    expect(html).not.toContain("tp-count");
    expect(html).toContain('aria-label="What Overview shows"');
    expect(html).not.toContain("Overview is for seeing");
    expect(html).toContain("Next thing card");
    expect(html).toContain("On hold &amp; waiting");
    expect(html).toContain("Waiting on someone or something");
    expect(html).toContain("Your Compass");
    expect(html).not.toContain(">Moving<");
    expect(html).not.toContain(">Why<");
  });
});

describe("Overview: the day roller sits at the top", () => {
  it("has two rolling columns, days on the left and that day's bookings on the right, before Needs attention", () => {
    const html = render([row("review", "Still right?", "x", 1)]);
    expect(html.indexOf("dd-line")).toBeGreaterThan(-1);
    expect(html.indexOf("dd-days")).toBeLessThan(html.indexOf("dd-items"));
    expect(html).toContain('aria-label="Today"');
    expect(html).toContain('aria-label="Tomorrow"');
    expect(html.indexOf("dd-row--now")).toBeLessThan(html.indexOf("Needs attention"));
    expect(html).toContain(">Now<");
  });

  it("gives each day only its own bookings, with no day headings", () => {
    const now = adelaideClock();
    const w = emptyWorkspace();
    const entries = drumEntries(widgetSnapshot(w, [], now.date, now.minutes), now.minutes);
    expect(dayRows(entries, 0).some(e => e.kind === "now")).toBe(true);
    expect(dayRows(entries, 1).every(e => e.day === 1 && e.kind !== "heading")).toBe(true);
    expect(dayRows(entries, 1)[0]?.title).toBe("Nothing booked");
  });
});
