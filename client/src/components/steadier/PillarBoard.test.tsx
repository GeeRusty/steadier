import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Imperative } from "../../domain/compass";
import { emptyProjectCompass } from "../../domain/compass";
import { createTask } from "../../domain/engine";
import { goalsField, newGoal, type Goal } from "../../domain/goals";
import { alsoServe, dropAlsoMarks, goalsBefore, mainOutcomeId, moveProject, nextStep, pillarBoard, removeAlso, restoreGoals, spokenBoard, traceOf, traceStopText } from "../../domain/pillarBoard";
import { TraceList } from "./TaskSheet";
import { emptyProjectSchedule } from "../../domain/time";
import type { Project, Task, Workspace } from "../../domain/types";
import PillarBoard from "./PillarBoard";

const stamp = "2026-12-02T09:00:00+10:30";
const AT = "2026-12-10T09:00:00+10:30";

function project(id: string, title: string, imperativeIds: string[] = []): Project {
  return {
    id, title, purpose: "", outcome: "", role: "direction", pattern: "timely", status: "active", milestones: [], progress: [],
    createdAt: stamp, updatedAt: stamp, schedule: emptyProjectSchedule(), compass: { ...emptyProjectCompass(), imperativeIds },
  } as Project;
}
function imperative(id: string, title: string, mapLinks: string[]): Imperative {
  return { id, title, reason: "", status: "active", setOn: "2026-10-27", retiredOn: null, notionUrl: null, decision: null, history: [], createdAt: stamp, updatedAt: stamp, mapLinks } as Imperative;
}
const goal = (level: Goal["level"], id: string, title: string, parent?: string, projects: string[] = []): Goal => ({
  ...newGoal(level, title, stamp, parent ? { parents: [{ id: parent, confirmed: true }] } : {}),
  id,
  projects: projects.map(p => ({ id: p, confirmed: true })),
});
function task(id: string, title: string, projectId: string, extra: Partial<Task> = {}): Task {
  return { ...createTask({ title }), id, projectId, ...extra } as Task;
}

/** The owner's shape, synthetic: 1 Health (developed), 2 Career, 3 Finance (empty), 4 Physical Environment (empty, Imperative). */
function workspace(): Workspace {
  return {
    version: 2,
    tasks: [
      task("t1", "Comwireit Cleaning", "jobs", { nextAction: "Go to Comwireit" }),
      task("t2", "Darrens home", "jobs", { state: "done", completedAt: "2026-12-09T15:00:00+10:30", photos: [{ id: "ph", hash: "a".repeat(64), addedAt: AT, label: null, width: 1, height: 1, bytes: 1, markup: [] }] }),
      task("t3", "Old job", "jobs", { state: "done", completedAt: "2026-11-20T15:00:00+10:30" }),
      task("t4", "Get the van clean", "backup", { state: "waiting", waitingFor: "Brendon" }),
    ],
    projects: [project("jobs", "Jobs skill income"), project("rusty", "Project Rusty Brain"), project("backup", "Back up to Date"), project("kingston", "Kingston up to Date", ["imp-k"]), project("garage", "Garage and shed")],
    focus: null,
    intention: null,
    imperatives: [imperative("imp-work", "Work", ["p2"]), imperative("imp-k", "Kingston up to Scratch", ["p4"])],
    goals: [
      goal("pillar", "p1", "Russell mental & Health"),
      goal("pillar", "p2", "Career"),
      goal("pillar", "p3", "Finance"),
      goal("pillar", "p4", "Physical Environment"),
      goal("value-goal", "vg1", "Mental Health and Development", "p1"),
      goal("value-goal", "vg2", "Career of choice", "p2"),
      goal("outcome", "o1", "To develop better mental clarity", "vg1", ["rusty", "backup"]),
      goal("outcome", "o2", "Satisfaction income streams", "vg2", ["jobs"]),
    ],
  } as unknown as Workspace;
}

describe("Pillars board: codes and homes", () => {
  it("codes every item from stored order, one parent each", () => {
    const b = pillarBoard(workspace(), "2026-12-10");
    expect(b.pillars.map(p => `${p.code} ${p.goal.title}`)).toEqual(["1 Russell mental & Health", "2 Career", "3 Finance", "4 Physical Environment"]);
    expect(b.codes.get("vg2")).toBe("2.1");
    expect(b.codes.get("o2")).toBe("2.1.1");
    expect(b.codes.get("jobs")).toBe("2.1.1.1");
    expect(b.codes.get("backup")).toBe("1.1.1.2");
  });

  it("folds an empty Pillar into Undeveloped unless an Imperative points to it, and suggests its No-home project", () => {
    const b = pillarBoard(workspace(), "2026-12-10");
    const finance = b.pillars[2];
    const physical = b.pillars[3];
    expect(finance).toMatchObject({ undeveloped: true, folded: true });
    expect(physical).toMatchObject({ undeveloped: true, folded: false });
    expect(physical.suggestions.map(p => p.title)).toEqual(["Kingston up to Date"]);
    expect(b.noHome.map(p => p.project.title)).toEqual(["Kingston up to Date", "Garage and shed"]);
  });

  it("gives each project its next step, or says what it waits on", () => {
    const w = workspace();
    expect(nextStep(w, "jobs")!.task.title).toBe("Comwireit Cleaning");
    expect(nextStep(w, "backup")).toMatchObject({ waiting: "waiting on Brendon" });
    expect(nextStep(w, "rusty")).toBeNull();
  });

  it("counts this month's done steps and their photos as evidence", () => {
    const career = pillarBoard(workspace(), "2026-12-10").pillars[1];
    expect(career.evidence.done.map(t => t.title)).toEqual(["Darrens home"]);
    expect(career.evidence.photos).toBe(1);
  });
});

describe("Pillars board: moving", () => {
  it("drag moves a project: one main home, new code, Undo puts it back exactly", () => {
    const w = workspace();
    const { workspace: moved, touched } = moveProject(w, "backup", "o2", AT);
    expect(mainOutcomeId(moved, "backup")).toBe("o2");
    expect(pillarBoard(moved, "2026-12-10").codes.get("backup")).toBe("2.1.1.2");
    expect(moved.goals!.find(g => g.id === "o1")!.projects.map(l => l.id)).toEqual(["rusty"]);
    const undone = restoreGoals(moved, goalsBefore(w, touched));
    expect(undone.goals).toEqual(w.goals);
  });

  it("a No-home project gets a home", () => {
    const { workspace: moved } = moveProject(workspace(), "kingston", "o1", AT);
    const b = pillarBoard(moved, "2026-12-10");
    expect(b.noHome.map(p => p.project.id)).not.toContain("kingston");
    expect(b.codes.get("kingston")).toBe("1.1.1.3");
  });

  it("Also serves… adds a second home shown as also under, without moving the main one", () => {
    const { workspace: w } = alsoServe(workspace(), "jobs", "o1", AT);
    expect(mainOutcomeId(w, "jobs")).toBe("o2");
    const b = pillarBoard(w, "2026-12-10");
    const jobs = b.pillars[1].valueGoals[0].outcomes[0].projects[0];
    expect(jobs.alsoUnder).toEqual(["1.1.1"]);
    expect(b.pillars[0].valueGoals[0].outcomes[0].alsoProjects.map(a => `${a.project.title} ${a.code}`)).toEqual(["Jobs skill income 2.1.1.1"]);
    // The mark survives saving and loading.
    expect(goalsField(JSON.parse(JSON.stringify(w.goals))).find(g => g.id === "o1")!.projects.at(-1)).toEqual({ id: "jobs", confirmed: true, also: true });
    // Removing the second home; the main one can't be removed this way.
    expect(removeAlso(w, "jobs", "o1", AT).workspace.goals!.find(g => g.id === "o1")!.projects.some(l => l.id === "jobs")).toBe(false);
    expect(removeAlso(w, "jobs", "o2", AT).touched).toEqual([]);
  });

  it("for a rollback, drops the also mark but keeps the link", () => {
    const { workspace: w } = alsoServe(workspace(), "jobs", "o1", AT);
    const { workspace: down, changed } = dropAlsoMarks(w);
    expect(changed).toBe(1);
    expect(down.goals!.find(g => g.id === "o1")!.projects.at(-1)).toEqual({ id: "jobs", confirmed: true });
  });

  it("refuses a bad also mark when loading", () => {
    const goals = JSON.parse(JSON.stringify(workspace().goals));
    goals[6].projects[0].also = false;
    expect(() => goalsField(goals)).toThrow(/also/);
  });

  it("reads aloud without the folded Pillars' detail", () => {
    const text = spokenBoard(pillarBoard(workspace(), "2026-12-10"));
    expect(text).toContain("Pillar 2, Career.");
    expect(text).toContain("Jobs skill income: next, Comwireit Cleaning.");
    expect(text).toContain("Undeveloped: Finance.");
  });
});

describe("Pillars board on a phone", () => {
  const html = renderToStaticMarkup(
    <PillarBoard workspace={workspace()} onOpenGoal={() => {}} onOpenProject={() => {}} onMutate={() => true} readOnly={false} />
  );

  it("shows one Pillar at a time with ‹ › and how many", () => {
    expect(html).toContain("1 of 3");
    expect(html).toContain("Russell mental &amp; Health");
    expect(html).not.toContain("Satisfaction income streams");
  });

  it("puts each + Add on its own level's line, with faint codes and ◇ for gaps", () => {
    expect(html).toContain("+ Value Goal");
    expect(html).toContain("+ Outcome");
    expect(html).toContain("+ Project");
    expect(html).toContain("1.1.1.2 · Project · 1 open step");
    expect(html).toContain("◇</span> No next step");
    expect(html).toContain("Next ▸ Get the van clean");
    expect(html).toContain("waiting on Brendon");
  });

  it("folds Finance into Undeveloped and lists No home yet", () => {
    expect(html).toContain("Undeveloped · folded");
    expect(html).toContain("3 Finance");
    expect(html).toContain("No home yet · 2");
  });

  it("has no colours of its own beyond the Imperative edge", () => {
    expect(html).not.toMatch(/style="[^"]*color/);
  });
});

describe("Trace on the task sheet", () => {
  const today = "2026-12-10";
  it("follows the main homes from the step up to the Pillar, with codes and the Imperative", () => {
    const w = workspace();
    const t = w.tasks.find(x => x.id === "t1")!;
    const trace = traceOf(w, t, pillarBoard(w, today));
    expect(trace.rungs.map(r => `${r.code} ${r.level} ${r.title}`)).toEqual([
      "2.1.1.1 Project Jobs skill income",
      "2.1.1 Goal Outcome Satisfaction income streams",
      "2.1 Value Goal Career of choice",
      "2 Pillar Career",
    ]);
    expect(trace.stop).toBeNull();
    expect(trace.imperatives).toEqual(["Work"]);
    const html = renderToStaticMarkup(<TraceList title={t.title} trace={trace} />);
    expect(html).toContain("This step");
    expect(html).toContain("Serves the Imperative Work, all the way up.");
    expect(html).not.toContain("◇");
  });

  it("follows the main home, not an also home", () => {
    let w = workspace();
    w = alsoServe(w, "jobs", "o1", AT).workspace;
    const trace = traceOf(w, w.tasks.find(x => x.id === "t1")!, pillarBoard(w, today));
    expect(trace.rungs[1].title).toBe("Satisfaction income streams");
  });

  it("stops at a step with no project, and offers to give it a home", () => {
    const w = workspace();
    const loose = task("t9", "Cricket all day", null as unknown as string);
    const trace = traceOf(w, loose, pillarBoard(w, today));
    expect(trace).toMatchObject({ rungs: [], stop: { kind: "no-project", inside: null }, imperatives: [] });
    const html = renderToStaticMarkup(<TraceList title="Cricket all day" trace={trace} onFix={() => {}} />);
    expect(html).toContain("◇ No home yet: the trace stops here");
    expect(html).toContain("Give it a home");
    expect(traceStopText({ kind: "no-project", inside: "Household" })).toBe("In Household, not a project: the trace stops here");
  });

  it("stops at a project with no Goal Outcome, still naming its Imperative", () => {
    const w = workspace();
    const t = task("t8", "Clear the gutters", "kingston");
    const trace = traceOf(w, t, pillarBoard(w, today));
    expect(trace.rungs.map(r => r.title)).toEqual(["Kingston up to Date"]);
    expect(trace.rungs[0].code).toBe("");
    expect(trace.stop).toEqual({ kind: "no-outcome" });
    expect(trace.imperatives).toEqual(["Kingston up to Scratch"]);
    const html = renderToStaticMarkup(<TraceList title="Clear the gutters" trace={trace} onFix={() => {}} />);
    expect(html).toContain("Open Pillars &amp; Goals");
    expect(html).toContain("Serves the Imperative Kingston up to Scratch.");
  });

  it("ignores a suggested (unconfirmed) project", () => {
    const w = workspace();
    const t = task("t7", "Maybe", "jobs");
    const suggested = { ...t, compass: { ...t.compass, projectSuggested: true } } as Task;
    expect(traceOf(w, suggested, pillarBoard(w, today)).stop).toEqual({ kind: "no-project", inside: null });
  });
});
