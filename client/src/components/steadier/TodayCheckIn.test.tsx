import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createTask } from "../../domain/engine";
import type { Task, Workspace } from "../../domain/types";
import TodayCheckIn from "./TodayCheckIn";
import TodayPlanView from "./TodayPlanView";
import { adelaideClock } from "../../domain/time";

function task(id: string, createdAt: string, patch: Partial<Task> = {}): Task {
  const base = createTask({ title: `Synthetic ${id}` }, createdAt.slice(0, 10));
  return { ...base, ...patch, id, title: patch.title ?? `Synthetic ${id}`, state: patch.state ?? "ready", createdAt, updatedAt: createdAt };
}

function workspace(tasks: Task[] = []): Workspace {
  return {
    version: 2,
    tasks,
    projects: [],
    focus: null,
    intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: "2026-10-01T09:00:00+10:30", lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [],
    reviews: [],
    goals: [],
  };
}

// Overdue for placement and dated: the morning check-in asks about it.
const stageThree = task("stage-3", "2026-10-31T00:00:00Z", { title: "Deliver gas heater to Andy", deadline: "2026-11-05" });
const handlers = { onOpenTask: () => true, onCompleteTask: () => true, onOpenProject: () => true, onOpenImperative: () => true };

function render(now: Date, tasks = [stageThree]) {
  return renderToStaticMarkup(
    <TodayCheckIn workspace={workspace(tasks)} revision={1} readOnly={false} now={now} {...handlers} />
  );
}

describe("Today check-in line", () => {
  it("asks one plain question with its answers right there, never a vague prompt", () => {
    const html = render(new Date("2026-11-04T08:00:00+10:30"));
    expect(html).toContain("Check-in · one question");
    expect(html).toContain("“Deliver gas heater to Andy” isn&#x27;t linked to a project yet – link it now?");
    expect(html).toContain(">Link it</button>");
    expect(html).toContain(">Later</button>");
    expect(html).not.toContain("Where should");
    expect(html).not.toMatch(/\d+ questions?/);
  });

  it("asks about a booked job today as “Your 2:00 pm … – done?” with Done, Move and Later", () => {
    const booked = task("booked", "2026-11-03T00:00:00Z", {
      title: "Fix gate",
      projectId: null,
      schedule: { ...stageThree.schedule, date: "2026-11-04", time: "14:00", minutes: 60, fixed: true },
    });
    const html = render(new Date("2026-11-04T17:30:00+10:30"), [booked]);
    expect(html).toMatch(/Your 2(:00)? ?pm “Fix gate” – done\?/);
    expect(html).toContain(">Done</button>");
    expect(html).toContain(">Move</button>");
    expect(html).toContain(">Later</button>");
  });

  it("is silent when no question is set: before 08:00, at weekends, or nothing to ask", () => {
    expect(render(new Date("2026-11-04T07:30:00+10:30"))).toBe("");
    expect(render(new Date("2026-11-07T09:00:00+10:30"))).toBe("");
    expect(render(new Date("2026-11-08T09:00:00+10:30"))).toBe("");
    expect(render(new Date("2026-11-04T08:00:00+10:30"), [])).toBe("");
  });

  it("sits at the top, above Next thing, so the day stays on the first screen", () => {
    const html = renderToStaticMarkup(
      <TodayPlanView
        workspace={workspace()}
        tasks={[]}
        readOnly={false}
        drum={() => <p className="drum-slot">drum</p>}
        tidy={[
          { key: "review", label: "Still right?", sub: "Tasks to check are still right", count: 3, onOpen: () => {} },
          { key: "weekly", label: "Weekly reset", sub: "Due now", count: 1, onOpen: () => {} },
          { key: "sort", label: "Not set up", sub: "x", count: 0, onOpen: () => {} },
        ]}
        allWork={<p className="allwork-slot">all</p>}
        checkIn={<p className="checkin-slot">line</p>}
        onDone={() => true}
        onFinishedEarly={() => true}
        onStart={() => {}}
        onOpenFocus={() => {}}
        onOpen={() => {}}
        onMove={() => {}}
        onDrop={() => true}
        onMutate={() => true}
        onChoose={() => true}
      />
    );
    expect(html.indexOf("checkin-slot")).toBeGreaterThan(-1);
    expect(html.indexOf("checkin-slot")).toBeLessThan(html.indexOf("Next thing · your choice"));
    // Your day first, then the check-in; All work folded at the very bottom.
    expect(html.indexOf("drum-slot")).toBeLessThan(html.indexOf("checkin-slot"));
    expect(html.indexOf("allwork-slot")).toBeGreaterThan(html.indexOf("Next thing · your choice"));
    // Nothing to act on: one quiet line, no 0 badge, no empty box.
    expect(html).toContain("Today · nothing to act on");
    expect(html).not.toContain("tp-count");
    expect(html).not.toContain("tp-act-list");
    // Tidy-up rows above zero, with their total; Needs attention heads both.
    expect(html).toContain("Needs attention");
    expect(html).toContain("Tidy-up · 4 when you have a moment");
    expect(html).toContain("Still right?");
    expect(html).not.toContain("Not set up");
    // The week strip and the day list are gone (the barrel does that now).
    expect(html).not.toContain("tp-agenda");
    expect(html).not.toContain("tp-week");
  });

  it("leaves the check-in's task out of the Today list while it's asked, and brings it back after", () => {
    const today = adelaideClock().date;
    const due = task("rego", "2026-10-01T09:00:00+10:30", { title: "Rego renewal", deadline: today });
    const view = (asking: string | null) =>
      renderToStaticMarkup(
        <TodayPlanView
          workspace={workspace([due])}
          tasks={[due]}
          readOnly={false}
          tidy={[]}
          askingTaskId={asking}
          onDone={() => true}
          onFinishedEarly={() => true}
          onStart={() => {}}
          onOpenFocus={() => {}}
          onOpen={() => {}}
          onMove={() => {}}
          onDrop={() => true}
          onMutate={() => true}
          onChoose={() => true}
        />
      );
    expect(view(null)).toContain("Today · things to act on now");
    expect(view(null)).toContain("Due today");
    const asked = view("rego");
    expect(asked).not.toContain("Due today");
    expect(asked).toContain("Today · nothing to act on");
  });
});
