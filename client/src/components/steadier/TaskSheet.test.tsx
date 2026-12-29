import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createTask } from "../../domain/engine";
import { emptyTaskSchedule } from "../../domain/time";
import type { Task, Workspace } from "../../domain/types";
import { emptyWorkspace } from "../../../../server/steadier/validation";
import TaskSheet, { type TaskSheetProps } from "./TaskSheet";

vi.mock("../ui/sheet", async () => {
  const R = await import("react");
  const Wrapper = ({ children, className }: { children?: React.ReactNode; className?: string }) =>
    R.createElement("div", { className }, children);
  return {
    Sheet: ({ children }: { children?: React.ReactNode }) => R.createElement(R.Fragment, null, children),
    SheetContent: Wrapper,
    SheetDescription: Wrapper,
    SheetTitle: Wrapper,
  };
});

const DAY = "2026-12-04";
const noop = () => false;

function task(title: string, extra: Partial<Task> = {}, schedule: Partial<Task["schedule"]> = {}): Task {
  const t = createTask({ title, state: "ready", nextAction: "Buy palings", actionConfirmed: true } as Partial<Task> & { title: string }, DAY);
  return { ...t, ...extra, schedule: { ...emptyTaskSchedule(), ...schedule } };
}

function render(t: Task, tasks: Task[] = [t], over: Partial<TaskSheetProps> = {}, ws: Partial<Workspace> = {}) {
  const workspace = { ...emptyWorkspace(), tasks, ...ws } as Workspace;
  return renderToStaticMarkup(
    <TaskSheet
      task={t}
      workspace={workspace}
      today={DAY}
      minute={16 * 60}
      onClose={() => {}}
      onApply={() => true}
      onDone={noop}
      onReopen={noop}
      onCompleteSubtask={noop}
      onOpenTask={() => {}}
      onReorderSubtasks={() => true}
      onConfirmSuggestion={noop}
      onDismissSuggestion={noop}
      onConfirmAll={noop}
      canUndo
      onUndo={() => {}}
      onAllSettings={() => {}}
      onDelete={() => true}
      {...over}
    />
  );
}

describe("TaskSheet: one sheet, view = edit", () => {
  it("shows the title, next action and notes as fields you type into, with no Edit or Save button", () => {
    const html = render(task("Replace the fence palings", { notes: "Measure first." }));
    expect(html).toContain('aria-label="Title"');
    expect(html).toContain("Replace the fence palings</textarea>");
    expect(html).toContain("Buy palings</textarea>");
    expect(html).toContain("Measure first.</textarea>");
    expect(html).not.toMatch(/>\s*Edit\s*</);
    expect(html).not.toMatch(/>\s*Save\s*</);
  });

  it("has the home on top, the When line, and the four tools", () => {
    const html = render(task("A"));
    expect(html).toContain("No Why yet");
    expect(html).toContain("No date");
    for (const label of ["Reminder", "Where", "Photo", "Compass"]) expect(html).toContain(`<span>${label}</span>`);
  });

  it("offers Not this week on a repeating task only", () => {
    const over = { onSkipThis: () => true };
    const weekly = task("Bins", {}, { date: DAY, repeat: { freq: "weekly", interval: 1, weekdays: [], monthDay: null, nthWeekday: null, until: null, count: null } });
    expect(render(weekly, [weekly], over)).toContain("Not this week");
    expect(render(task("Once"), undefined, over)).not.toContain("Not this");
    expect(render(weekly, [weekly], { ...over, readOnly: true })).not.toContain("Not this");
  });

  it("shows a step count only when there are steps", () => {
    expect(render(task("A"))).not.toContain("Steps ·");
    const parent = task("P", { checklist: [{ id: "s1", text: "Measure", done: true }, { id: "s2", text: "Buy", done: false }] });
    const child = task("Nail up", { parent: { id: parent.id, suggested: false } });
    const html = render(parent, [parent, child]);
    expect(html).toContain("Steps · 1 of 3");
    expect(html).toContain("Nail up");
    expect(html).toContain("+ Add");
  });

  it("says overdue in red only when it runs into something fixed", () => {
    const late = task("Pick up the car", {}, { date: "2026-12-03", minutes: 60 });
    expect(render(late)).not.toContain("ts-overdue");
    const dentist = task("Dentist", {}, { date: DAY, time: "16:30", minutes: 30, fixed: true });
    const html = render(late, [late, dentist]);
    expect(html).toContain('<span class="ts-overdue">overdue</span>');
    expect(html).toContain("Runs into Dentist at 4:30 pm");
  });

  it("opens with the When choices when asked (Today's Move it)", () => {
    expect(render(task("A"), undefined, { openWhen: true })).toContain("Next week");
    expect(render(task("A"))).not.toContain("Next week");
  });

  it("marks Imperative work with the green bar only", () => {
    expect(render(task("A"))).not.toContain("ts-green");
  });
});

describe("TaskSheet: Why · trace to the Pillar", () => {
  it("starts folded, and peeks where the trace stops", () => {
    const html = render(task("Cricket all day"));
    expect(html).toContain("Why · trace to the Pillar");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("◇ stops short");
    expect(html).not.toContain("ts-trace-list");
  });
});
