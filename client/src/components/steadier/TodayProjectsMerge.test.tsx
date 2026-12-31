import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Imperative } from "../../domain/compass";
import { emptyProjectCompass } from "../../domain/compass";
import { newGoal } from "../../domain/goals";
import { emptyProjectSchedule, adelaideClock, shiftDays } from "../../domain/time";
import { shortDay } from "../../domain/dayBarrel";
import type { Project, Workspace } from "../../domain/types";
import DayDrum from "./DayDrum";
import DayListView from "./DayListView";
import { addBlock } from "../../domain/blocks";
import { dayList } from "../../domain/dayList";
import ProjectsHub from "./ProjectsHub";

const stamp = "2026-11-02T17:00:00+10:30";

function project(id: string, title: string, imperativeIds: string[] = []): Project {
  return {
    id,
    title,
    purpose: "",
    outcome: "",
    role: "direction",
    pattern: "timely",
    status: "active",
    milestones: [],
    progress: [],
    createdAt: stamp,
    updatedAt: stamp,
    schedule: emptyProjectSchedule(),
    compass: { ...emptyProjectCompass(), imperativeIds },
  } as Project;
}

function workspace(): Workspace {
  const pillar = { ...newGoal("pillar", "Career", stamp), id: "p1" };
  const empty = { ...newGoal("pillar", "Finance", stamp), id: "p2" };
  const vg = { ...newGoal("value-goal", "Career of choice", stamp, { parents: [{ id: "p1", confirmed: true }] }), id: "vg1" };
  const outcome = {
    ...newGoal("outcome", "Satisfaction income streams", stamp, { parents: [{ id: "vg1", confirmed: true }] }),
    id: "o1",
    projects: [{ id: "jobs", confirmed: true }],
  };
  const work: Imperative = {
    id: "imp-work",
    title: "Work",
    reason: "New better income",
    status: "active",
    setOn: "2026-10-27",
    retiredOn: null,
    notionUrl: null,
    decision: null,
    history: [],
    createdAt: stamp,
    updatedAt: stamp,
  };
  return {
    version: 2,
    tasks: [],
    projects: [project("jobs", "Jobs skill income", ["imp-work"]), project("garage", "Garage and shed")],
    focus: null,
    intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: "2026-10-01T09:00:00+10:30", lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [work],
    reviews: [],
    goals: [pillar, empty, vg, outcome],
  } as Workspace;
}

describe("Your day barrel on Today", () => {
  it("has Week · Day · Bookings columns and the Day | Week | Month switch", () => {
    const html = renderToStaticMarkup(<DayDrum workspace={workspace()} tasks={[]} onOpenTask={() => {}} onAddAt={() => {}} />);
    const today = adelaideClock().date;
    expect(html).toContain("Your day · ");
    expect(html).toContain("This week");
    expect(html).toContain(shortDay(today));
    expect(html).toContain(">Today<");
    for (const v of ["Day", "Week", "Month"]) expect(html).toContain(`>${v}</button>`);
    // Opens on Day: the hour line, not the week rows or the month grid.
    expect(html).toContain("dd-track");
    expect(html).not.toContain("dd-week-row");
    expect(html).not.toContain("dd-month-cell");
  });
});

describe("Blocks on Today", () => {
  const today = adelaideClock().date;
  const other = shiftDays(today, 2);
  const w = addBlock(workspace(), { name: "Admin", start: "09:00", minutes: 95, firstDate: other, repeat: [] }, "b1", "2026-12-01T09:00:00+10:30");
  it("the barrel and day line show the picked day's blocks", () => {
    const html = renderToStaticMarkup(<DayDrum workspace={w} tasks={[]} date={other} onOpenTask={() => {}} />);
    expect(html).toContain("Admin");
    expect(html).toContain("dd-zone");
  });
  it("a picked day shows its blocks with free time and Back to today; today doesn't", () => {
    const view = (day: string) =>
      renderToStaticMarkup(
        <DayListView workspace={w} tasks={[]} list={dayList(w, [], day, today, 600)} day={day} today={today} minute={600} readOnly={false} openBlock={null} onOpenBlock={() => {}} onOpenTask={() => {}} onDone={() => {}} onMutate={() => true} onToday={() => {}} onMove={() => {}} wrapped={new Set()} />
      );
    expect(view(other)).toContain("1h 35m free");
    expect(view(other)).toContain("Back to today");
    expect(view(today)).not.toContain("Back to today");
    expect(view(today)).toContain("bk-nowrule");
  });
});

describe("Projects tab", () => {
  const html = renderToStaticMarkup(
    <ProjectsHub
      workspace={workspace()}
      today="2026-12-01"
      review={[
        { key: "weekly", label: "Weekly reset", sub: "Due now · not done yet", value: "Start", onOpen: () => {} },
        { key: "linkcheck", label: "Not linked up", value: "0", onOpen: () => {} },
      ]}
      held={[{ key: "held", label: "On hold", value: "2", onOpen: () => {} }]}
      more={[{ key: "ideas", label: "Front of Mind", onOpen: () => {} }]}
      onOpenProject={() => {}}
      onOpenGoal={() => {}}
      onOpenImperative={() => {}}
      onOpenBoard={() => {}}
    />
  );

  it("shows Review (rows at zero left out), Imperatives, then a link to the Pillars & Goals board", () => {
    expect(html).toContain("Weekly reset");
    expect(html).not.toContain("Not linked up");
    expect(html).toContain("Imperatives · 1 active");
    expect(html.indexOf("Review")).toBeLessThan(html.indexOf("Imperatives · 1 active"));
    expect(html).toContain("Pillars &amp; Goals");
  });

  it("doesn't repeat the Pillar tree: that lives on the board", () => {
    expect(html).not.toContain("Career of choice");
    expect(html).not.toContain("Satisfaction income streams");
  });

  it("lists active projects not under a Goal Outcome, then On hold & waiting and Also here", () => {
    expect(html).toContain("Not under a Goal Outcome yet · 1");
    expect(html).toContain("Garage and shed");
    expect(html).toContain("On hold &amp; waiting");
    expect(html).toContain("Front of Mind");
  });
});
