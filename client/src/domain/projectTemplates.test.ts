import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { createTask } from "./engine";
import { emptyProjectCompass } from "./compass";
import { addLink, addTemplate, linksFor } from "./lists";
import { emptyProjectSchedule, emptyTaskSchedule } from "./time";
import { validateWorkspace } from "./transfer";
import {
  dayText,
  saveTemplate,
  startFromTemplate,
  startPreview,
  templateFromProject,
  templateSpan,
} from "./projectTemplates";
import type { Project, Task, Workspace } from "./types";

const STAMP = "2026-11-29T12:00:00";

function project(id: string, extra: Partial<Project> = {}): Project {
  return {
    id,
    title: "Kingston trip, Oct",
    purpose: "",
    outcome: "Shack opened, week away, shack left tidy",
    role: "support",
    pattern: "timely",
    status: "achieved",
    milestones: [{ id: "m1", title: "Home", done: true }],
    progress: [{ at: STAMP, text: "went well" }],
    schedule: { ...emptyProjectSchedule(), milestoneDates: [{ id: "m1", date: "2026-10-24" }] },
    compass: { ...emptyProjectCompass(), imperativeIds: ["imp-on", "imp-old"] },
    createdAt: STAMP,
    updatedAt: STAMP,
    ...extra,
  };
}

function task(id: string, title: string, schedule: Partial<Task["schedule"]>, extra: Partial<Task> = {}): Task {
  return {
    ...createTask({ id, title, nextAction: title, projectId: "p1", state: "done" } as Partial<Task> & { title: string }),
    schedule: { ...emptyTaskSchedule(), ...schedule, completions: ["2026-10-18"] },
    completedAt: STAMP,
    history: [{ at: STAMP, text: "done" }],
    ...extra,
  };
}

function setup(): Workspace {
  let w: Workspace = {
    ...emptyWorkspace(),
    imperatives: [
      { id: "imp-on", title: "Family time", reason: "", status: "active", setOn: "2026-10-01", retiredOn: null, notionUrl: null, decision: null, history: [], createdAt: STAMP, updatedAt: STAMP },
      { id: "imp-old", title: "Old focus", reason: "", status: "retired", setOn: "2026-01-01", retiredOn: "2026-06-01", notionUrl: null, decision: null, history: [], createdAt: STAMP, updatedAt: STAMP },
    ],
    projects: [project("p1")],
    tasks: [
      task("t1", "Check tyres", { date: "2026-10-15" }),
      task("t2", "Drive to Kingston", { date: "2026-10-18", time: "09:00", minutes: 240, fixed: true, reminders: [{ id: "r", minutesBefore: 30, anchor: "slot" }] }),
      task("t3", "Leave the shack", { date: "2026-10-24" }),
      task("t4", "Ask about the mail", {}),
      task("t5", "Dropped one", { date: "2026-10-16" }, { droppedAt: STAMP }),
    ],
  };
  w = addTemplate(w, "list-leave", "Leaving the shack", STAMP);
  w = addLink(w, "l1", "list-leave", { kind: "task", id: "t3" }, "attached", STAMP);
  return w;
}

describe("Saving a project as a template", () => {
  it("keeps the shape with day numbers from the earliest day, and leaves done marks and history behind", () => {
    const t = templateFromProject(setup(), "p1", STAMP, "tpl")!;
    expect(t.tasks.map(x => [x.title, dayText(x.day)])).toEqual([
      ["Check tyres", "day 0"],
      ["Drive to Kingston", "day +3"],
      ["Leave the shack", "day +9"],
      ["Ask about the mail", "no date"],
    ]);
    const drive = t.tasks[1];
    expect(drive).toMatchObject({ time: "09:00", minutes: 240, fixed: true, ready: true });
    expect(drive.reminders).toEqual([{ minutesBefore: 30, anchor: "slot" }]);
    expect(t.tasks[2].lists).toEqual([{ templateId: "list-leave", mode: "attached" }]);
    expect(t.milestones).toMatchObject([{ title: "Home", day: 9 }]);
    expect(JSON.stringify(t)).not.toMatch(/went well|completions|2026-10-18|"done"/);
    expect(templateSpan(t)).toBe("4 tasks · day 0 to day +9 · 1 list");
  });
});

describe("Starting a project from a template", () => {
  const ready = () => {
    const w = setup();
    const t = templateFromProject(w, "p1", STAMP, "tpl")!;
    return { w: saveTemplate(w, t), t };
  };

  it("start date puts the earliest day on the date picked; the big day puts day 0 there", () => {
    const { w, t } = ready();
    expect(startPreview(w, t, "2026-12-09", "start", "2026-11-29").rows.map(r => r.date)).toEqual([
      "2026-12-09", "2026-12-12", "2026-12-18", null,
    ]);
    expect(startPreview(w, t, "2026-12-12", "bigday", "2026-11-29").rows[0].date).toBe("2026-12-12");
  });

  it("shows grey chips for days before today and overlapping bookings, and moves nothing", () => {
    const { w, t } = ready();
    const busy: Workspace = {
      ...w,
      tasks: [...w.tasks, { ...createTask({ title: "Dentist", state: "ready" } as Partial<Task> & { title: string }), schedule: { ...emptyTaskSchedule(), date: "2026-12-12", time: "11:00", minutes: 60, fixed: true } }],
    };
    const p = startPreview(busy, t, "2026-11-26", "start", "2026-11-29");
    expect(p.rows[0].chips).toEqual(["before today"]);
    expect(startPreview(busy, t, "2026-12-09", "start", "2026-11-29").rows[1].chips).toEqual(["overlaps Dentist 11am"]);
    expect(p.imperatives).toEqual([{ title: "Family time", linked: true }, { title: "Old focus", linked: false }]);
  });

  it("creates one fresh project with its tasks, lists and only active Imperatives", () => {
    const { w, t } = ready();
    const leaveOut = [t.tasks[3].id];
    const { workspace, projectId, taskCount } = startFromTemplate(w, t, { title: "Kingston trip, Dec", date: "2026-12-09", mode: "start", leaveOut, stamp: STAMP });
    expect(taskCount).toBe(3);
    const p = workspace.projects.find(x => x.id === projectId)!;
    expect(p).toMatchObject({ title: "Kingston trip, Dec", status: "active", progress: [] });
    expect(p.milestones[0].done).toBe(false);
    expect(p.schedule.milestoneDates[0].date).toBe("2026-12-18");
    expect(p.compass.imperativeIds).toEqual(["imp-on"]);
    const made = workspace.tasks.filter(x => x.projectId === projectId);
    expect(made.map(x => [x.title, x.state, x.schedule.date])).toEqual([
      ["Check tyres", "ready", "2026-12-09"],
      ["Drive to Kingston", "ready", "2026-12-12"],
      ["Leave the shack", "ready", "2026-12-18"],
    ]);
    expect(made.every(x => x.completedAt === null && x.schedule.completions.length === 0)).toBe(true);
    expect(made[1].schedule).toMatchObject({ time: "09:00", fixed: true });
    expect(made[0].history.at(-1)!.text).toContain("Kingston trip");
    expect(linksFor(workspace, "task", made[2].id).map(l => l.templateId)).toEqual(["list-leave"]);
    // The template and the old project are untouched.
    expect(workspace.projectTemplates).toEqual(w.projectTemplates);
    expect(workspace.projects.find(x => x.id === "p1")).toEqual(w.projects[0]);
  });

  it("survives a save and reload", () => {
    const { w } = ready();
    const back = validateWorkspace(JSON.parse(JSON.stringify(w)));
    expect(back.projectTemplates).toEqual(w.projectTemplates);
    const broken = JSON.parse(JSON.stringify(w));
    broken.projectTemplates[0].tasks[0].day = 1.5;
    expect(() => validateWorkspace(broken)).toThrow(/whole day number/);
  });
});
