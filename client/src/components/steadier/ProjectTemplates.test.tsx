import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyWorkspace } from "../../../../server/steadier/validation";
import { emptyProjectCompass } from "../../domain/compass";
import { emptyProjectSchedule, emptyTaskSchedule } from "../../domain/time";
import { createTask } from "../../domain/engine";
import { saveTemplate, templateFromProject } from "../../domain/projectTemplates";
import type { Task, Workspace } from "../../domain/types";
import ProjectTemplates from "./ProjectTemplates";

const STAMP = "2026-11-29T12:00:00";
function ws(): Workspace {
  const w: Workspace = {
    ...emptyWorkspace(),
    projects: [{ id: "p1", title: "Kingston trip", purpose: "", outcome: "Week away", role: "support", pattern: "timely", status: "active", milestones: [], progress: [], schedule: emptyProjectSchedule(), compass: emptyProjectCompass(), createdAt: STAMP, updatedAt: STAMP }],
    tasks: [{ ...createTask({ id: "t1", title: "Drive to Kingston", projectId: "p1" } as Partial<Task> & { title: string }), schedule: { ...emptyTaskSchedule(), date: "2026-12-12", time: "09:00", minutes: 240, fixed: true } }],
  };
  return saveTemplate(w, templateFromProject(w, "p1", STAMP, "tpl")!);
}
const render = (screen: Parameters<typeof ProjectTemplates>[0]["screen"]) =>
  renderToStaticMarkup(
    <ProjectTemplates screen={screen} onScreen={() => {}} workspace={ws()} readOnly={false} onMutate={() => true} onClose={() => {}} onCreated={() => {}} />
  );

describe("Project templates screens", () => {
  it("lists templates with their span", () => {
    const html = render({ kind: "list" });
    expect(html).toContain("Kingston trip");
    expect(html).toContain("1 task · day 0");
  });
  it("Save as template shows what goes in and says the project isn't changed", () => {
    const html = render({ kind: "save", projectId: "p1" });
    expect(html).toContain("The project itself is not changed");
    expect(html).toContain("Goes in");
    expect(html).toContain("9am–1pm · 4h · booked");
  });
  it("the confirm screen offers both day 0 choices and names the count", () => {
    const html = render({ kind: "start", id: "tpl" });
    expect(html).toContain("The start date");
    expect(html).toContain("The big day");
    expect(html).toContain("Create project and 1 task");
    expect(html).toContain("Nothing is made until you tap Create");
  });
});
