import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Imperative } from "../../domain/compass";
import { emptyProjectCompass } from "../../domain/compass";
import { newGoal } from "../../domain/goals";
import { emptyProjectSchedule, adelaideClock } from "../../domain/time";
import { shortDay } from "../../domain/dayBarrel";
import type { Project, Workspace } from "../../domain/types";
import DayDrum from "./DayDrum";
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

describe("Projects: Pillars down to projects", () => {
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
      onAddMap={() => {}}
    />
  );

  it("shows Review (rows at zero left out), Imperatives, then the Pillars in stored order", () => {
    expect(html).toContain("Weekly reset");
    expect(html).not.toContain("Not linked up");
    expect(html).toContain("Imperatives · 1 active");
    expect(html.indexOf("Review")).toBeLessThan(html.indexOf("Imperatives · 1 active"));
    expect(html.indexOf(">Career<")).toBeLessThan(html.indexOf(">Finance<"));
  });

  it("opens a Pillar with work under it down to its projects; an empty one stays folded", () => {
    expect(html).toContain("Career of choice");
    expect(html).toContain("Satisfaction income streams");
    expect(html).toContain("Jobs skill income");
    expect(html).toContain("no Value Goal");
  });

  it("lists active projects not under a Goal Outcome, then On hold & waiting and Also here", () => {
    expect(html).toContain("Not under a Goal Outcome yet · 1");
    expect(html).toContain("Garage and shed");
    expect(html).toContain("On hold &amp; waiting");
    expect(html).toContain("Front of Mind");
  });
});
