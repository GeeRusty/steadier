/**
 * Project templates (owner, 29 Nov 2026): save a project's shape (outcome,
 * tasks with day numbers, attached lists, Imperative and Outcome links) and
 * start a fresh copy later. Nothing is created until the owner confirms the
 * preview. A template and the projects started from it never change each
 * other. Lists are linked by id, not copied.
 *
 * Day numbers count from day 0. When starting, day 0 is either the date
 * picked ("the big day") or worked out so the earliest day lands on the
 * date picked ("the start date").
 */
import { addLink, findTemplate, linksFor } from "./lists";
import { createTask } from "./engine";
import { emptyProjectCompass, emptyTaskCompass } from "./compass";
import { linkProject } from "./goals";
import {
  copyRepeat,
  daysBetween,
  emptyProjectSchedule,
  emptyTaskSchedule,
  isDate,
  isTime,
  shiftDays,
  type RepeatRule,
} from "./time";
import type { Context, LifePattern, LifeRole, ListLink, Project, Task, Workspace } from "./types";

export const MAX_PROJECT_TEMPLATES = 100;
export const MAX_TEMPLATE_TASKS = 200;
const MAX_DAY = 3660;

export interface TemplateListLink {
  templateId: string;
  mode: ListLink["mode"];
}

export interface TemplateTask {
  id: string;
  title: string;
  nextAction: string;
  notes: string;
  purpose: string;
  estimate: number;
  context: Context;
  role: LifeRole | null;
  pattern: LifePattern | null;
  /** False when the source was still waiting in Sort. */
  ready: boolean;
  actionConfirmed: boolean;
  checklist: string[];
  /** Day number of the planned day, or null for no date. */
  day: number | null;
  time: string | null;
  minutes: number | null;
  fixed: boolean;
  deadlineDay: number | null;
  deadlineTime: string | null;
  reminders: { minutesBefore: number; anchor: "slot" | "deadline" }[];
  repeat: RepeatRule | null;
  /** Another task in this template. */
  parentId: string | null;
  placeId: string | null;
  imperativeIds: string[];
  lists: TemplateListLink[];
}

export interface ProjectTemplate {
  id: string;
  title: string;
  outcome: string;
  purpose: string;
  role: LifeRole;
  pattern: LifePattern;
  labelsConfirmed: boolean;
  imperativeIds: string[];
  /** Goal Outcomes the project served (confirmed links only). */
  outcomeIds: string[];
  milestones: { id: string; title: string; day: number | null }[];
  lists: TemplateListLink[];
  tasks: TemplateTask[];
  createdAt: string;
  updatedAt: string;
}

export type DayZero = "start" | "bigday";

function newId(prefix: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return `${prefix}-${c.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function templatesOf(workspace: Workspace): ProjectTemplate[] {
  return workspace.projectTemplates ?? [];
}

// ---------------------------------------------------------------------------
// Making a template from a project

function listLinksOf(workspace: Workspace, kind: "task" | "project", id: string): TemplateListLink[] {
  return linksFor(workspace, kind, id).map(l => ({ templateId: l.templateId, mode: l.mode }));
}

/** Tasks kept in a template: everything in the project except dropped ones. */
export function templateSourceTasks(workspace: Workspace, projectId: string): Task[] {
  return workspace.tasks.filter(t => t.projectId === projectId && !t.droppedAt);
}

function plannedDate(task: Task): string | null {
  return task.schedule.date ?? task.schedule.repeatOccurrenceDate ?? task.schedule.flexibleWindow?.startDate ?? null;
}

/** Day 0 of a project: its earliest planned day, deadline or milestone date. */
export function projectDayZero(workspace: Workspace, project: Project): string | null {
  const dates: string[] = [];
  for (const t of templateSourceTasks(workspace, project.id)) {
    const d = plannedDate(t);
    if (d) dates.push(d);
    if (t.deadline) dates.push(t.deadline);
  }
  for (const m of project.schedule.milestoneDates) dates.push(m.date);
  return dates.sort()[0] ?? null;
}

export function templateFromProject(
  workspace: Workspace,
  projectId: string,
  stamp: string,
  id: string = newId("ptemplate")
): ProjectTemplate | null {
  const project = workspace.projects.find(p => p.id === projectId);
  if (!project) return null;
  const zero = projectDayZero(workspace, project);
  const dayOf = (date: string | null | undefined) => (date && zero ? daysBetween(zero, date) : null);
  const source = templateSourceTasks(workspace, project.id).slice(0, MAX_TEMPLATE_TASKS);
  const ids = new Map(source.map(t => [t.id, newId("ttask")]));
  const places = new Set((workspace.places ?? []).map(p => p.id));
  const tasks: TemplateTask[] = source.map(t => ({
    id: ids.get(t.id)!,
    title: t.title,
    nextAction: t.nextAction,
    notes: t.notes,
    purpose: t.purpose,
    estimate: t.estimate,
    context: t.context,
    role: t.role,
    pattern: t.pattern,
    ready: t.state !== "inbox",
    actionConfirmed: t.actionConfirmed !== false,
    checklist: t.checklist.map(c => c.text),
    day: dayOf(plannedDate(t)),
    time: t.schedule.time,
    minutes: t.schedule.minutes,
    fixed: t.schedule.fixed,
    deadlineDay: dayOf(t.deadline),
    deadlineTime: t.schedule.deadlineTime,
    reminders: t.schedule.reminders.map(r => ({ minutesBefore: r.minutesBefore, anchor: r.anchor })),
    repeat: t.schedule.repeat ? copyRepeat({ ...t.schedule.repeat, until: null, count: null }) : null,
    parentId: t.parent && !t.parent.suggested ? ids.get(t.parent.id) ?? null : null,
    placeId: t.placeId && places.has(t.placeId) ? t.placeId : null,
    imperativeIds: t.compass.imperativesSuggested ? [] : [...t.compass.imperativeIds],
    lists: listLinksOf(workspace, "task", t.id),
  }));
  const milestoneDay = new Map(project.schedule.milestoneDates.map(m => [m.id, dayOf(m.date)]));
  const outcomeIds = (workspace.goals ?? [])
    .filter(g => g.level === "outcome" && g.projects.some(l => l.id === project.id && l.confirmed))
    .map(g => g.id);
  return {
    id,
    title: project.title,
    outcome: project.outcome,
    purpose: project.purpose,
    role: project.role,
    pattern: project.pattern,
    labelsConfirmed: project.compass.labelsConfirmed,
    imperativeIds: project.compass.imperativesSuggested ? [] : [...project.compass.imperativeIds],
    outcomeIds,
    milestones: project.milestones.map(m => ({ id: newId("tmile"), title: m.title, day: milestoneDay.get(m.id) ?? null })),
    lists: listLinksOf(workspace, "project", project.id),
    tasks: sortTemplateTasks(tasks),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/** By day only (no date last), then as saved. Never by priority. */
export function sortTemplateTasks(tasks: TemplateTask[]): TemplateTask[] {
  return tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const da = a.t.day ?? Number.POSITIVE_INFINITY;
      const db = b.t.day ?? Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      const ta = a.t.time ?? "99:99";
      const tb = b.t.time ?? "99:99";
      return ta !== tb ? (ta < tb ? -1 : 1) : a.i - b.i;
    })
    .map(x => x.t);
}

export function saveTemplate(workspace: Workspace, template: ProjectTemplate): Workspace {
  const list = templatesOf(workspace);
  const exists = list.some(t => t.id === template.id);
  if (!exists && list.length >= MAX_PROJECT_TEMPLATES) return workspace;
  const clean = { ...template, title: template.title.slice(0, 300), tasks: sortTemplateTasks(template.tasks) };
  return {
    ...workspace,
    projectTemplates: exists ? list.map(t => (t.id === template.id ? clean : t)) : [...list, clean],
  };
}

export function removeTemplate(workspace: Workspace, templateId: string): Workspace {
  const list = templatesOf(workspace);
  if (!list.some(t => t.id === templateId)) return workspace;
  return { ...workspace, projectTemplates: list.filter(t => t.id !== templateId) };
}

export function blankTemplateTask(title: string, day: number | null = 0): TemplateTask {
  return {
    id: newId("ttask"),
    title: title.trim().slice(0, 300),
    nextAction: "",
    notes: "",
    purpose: "",
    estimate: 15,
    context: "anywhere",
    role: null,
    pattern: null,
    ready: true,
    actionConfirmed: true,
    checklist: [],
    day,
    time: null,
    minutes: null,
    fixed: false,
    deadlineDay: null,
    deadlineTime: null,
    reminders: [],
    repeat: null,
    parentId: null,
    placeId: null,
    imperativeIds: [],
    lists: [],
  };
}

/** "day 0", "day +7", "day −3", "no date". */
export function dayText(day: number | null): string {
  if (day === null) return "no date";
  if (day === 0) return "day 0";
  return day > 0 ? `day +${day}` : `day −${-day}`;
}

export function templateSpan(template: ProjectTemplate): string {
  const days = template.tasks.map(t => t.day).filter((d): d is number => d !== null);
  const lists = new Set([...template.lists, ...template.tasks.flatMap(t => t.lists)].map(l => l.templateId)).size;
  const parts = [`${template.tasks.length} task${template.tasks.length === 1 ? "" : "s"}`];
  if (days.length) {
    const lo = Math.min(...days);
    const hi = Math.max(...days);
    parts.push(lo === hi ? dayText(lo) : `${dayText(lo)} to ${dayText(hi)}`);
  }
  if (lists) parts.push(`${lists} list${lists === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// Starting a project from a template: the preview, then the confirmed create

export interface StartRow {
  taskId: string;
  title: string;
  date: string | null;
  time: string | null;
  minutes: number | null;
  fixed: boolean;
  deadline: string | null;
  listTitles: string[];
  /** Grey chips: "before today", "overlaps Dentist 3pm". */
  chips: string[];
}

export interface StartPreview {
  dayZero: string;
  rows: StartRow[];
  milestones: { title: string; date: string | null }[];
  imperatives: { title: string; linked: boolean }[];
  outcomes: string[];
  projectLists: string[];
}

function allDays(template: ProjectTemplate): number[] {
  return [
    ...template.tasks.flatMap(t => [t.day, t.deadlineDay]),
    ...template.milestones.map(m => m.day),
  ].filter((d): d is number => d !== null);
}

export function dayZeroFor(template: ProjectTemplate, date: string, mode: DayZero): string {
  if (mode === "bigday") return date;
  const days = allDays(template);
  return days.length ? shiftDays(date, -Math.min(...days)) : date;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function clock(time: string): string {
  const m = minutesOf(time);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

/** Bookings already in the workspace that a booked row would land on. */
function overlaps(workspace: Workspace, date: string, time: string, minutes: number): string[] {
  const start = minutesOf(time);
  const end = start + Math.max(5, minutes);
  return workspace.tasks
    .filter(t => t.state !== "done" && !t.droppedAt && t.schedule.fixed && t.schedule.date === date && t.schedule.time)
    .filter(t => {
      const s = minutesOf(t.schedule.time!);
      const e = s + Math.max(5, t.schedule.minutes ?? t.estimate);
      return s < end && start < e;
    })
    .map(t => `overlaps ${t.title.slice(0, 40)} ${clock(t.schedule.time!)}`);
}

export function startPreview(
  workspace: Workspace,
  template: ProjectTemplate,
  date: string,
  mode: DayZero,
  today: string
): StartPreview {
  const zero = dayZeroFor(template, date, mode);
  const at = (day: number | null) => (day === null ? null : shiftDays(zero, day));
  const listTitle = (id: string) => findTemplate(workspace, id)?.title ?? null;
  const rows: StartRow[] = template.tasks.map(t => {
    const d = at(t.day);
    const deadline = at(t.deadlineDay);
    const chips: string[] = [];
    if ((d && d < today) || (deadline && deadline < today)) chips.push("before today");
    if (d && t.fixed && t.time) chips.push(...overlaps(workspace, d, t.time, t.minutes ?? t.estimate).slice(0, 1));
    return {
      taskId: t.id,
      title: t.title,
      date: d,
      time: t.time,
      minutes: t.minutes,
      fixed: t.fixed && !!d,
      deadline,
      listTitles: t.lists.map(l => listTitle(l.templateId)).filter((x): x is string => !!x),
      chips: chips.slice(0, 2),
    };
  });
  const imperatives = template.imperativeIds.map(id => {
    const imp = workspace.imperatives.find(i => i.id === id);
    return { title: imp?.title ?? "An Imperative that's gone", linked: imp?.status === "active" };
  });
  const outcomes = template.outcomeIds
    .map(id => (workspace.goals ?? []).find(g => g.id === id && g.level === "outcome" && g.status === "active")?.title)
    .filter((x): x is string => !!x);
  return {
    dayZero: zero,
    rows,
    milestones: template.milestones.map(m => ({ title: m.title, date: at(m.day) })),
    imperatives,
    outcomes,
    projectLists: template.lists.map(l => listTitle(l.templateId)).filter((x): x is string => !!x),
  };
}

export interface StartChoice {
  title: string;
  date: string;
  mode: DayZero;
  /** Template task ids to leave out this time. */
  leaveOut: string[];
  stamp: string;
}

/**
 * The confirmed create: one project and its tasks, in one change. Retired or
 * missing Imperatives, Outcomes, places and lists are simply not linked.
 */
export function startFromTemplate(
  workspace: Workspace,
  template: ProjectTemplate,
  choice: StartChoice
): { workspace: Workspace; projectId: string; taskCount: number } {
  const zero = dayZeroFor(template, choice.date, choice.mode);
  const at = (day: number | null) => (day === null ? null : shiftDays(zero, day));
  const activeImperatives = new Set(workspace.imperatives.filter(i => i.status === "active").map(i => i.id));
  const places = new Set((workspace.places ?? []).map(p => p.id));
  const skip = new Set(choice.leaveOut);
  const projectId = newId("project");
  const milestones = template.milestones.map(m => ({ id: newId("milestone"), title: m.title, done: false, day: m.day }));
  const project: Project = {
    id: projectId,
    title: choice.title.trim().slice(0, 300) || template.title,
    purpose: template.purpose,
    outcome: template.outcome,
    role: template.role,
    pattern: template.pattern,
    status: "active",
    milestones: milestones.map(({ day: _d, ...m }) => m),
    progress: [],
    schedule: {
      ...emptyProjectSchedule(),
      milestoneDates: milestones
        .filter(m => m.day !== null)
        .map(m => ({ id: m.id, date: at(m.day)! })),
    },
    compass: {
      ...emptyProjectCompass(),
      labelsConfirmed: template.labelsConfirmed,
      imperativeIds: template.imperativeIds.filter(id => activeImperatives.has(id)),
    },
    createdAt: choice.stamp,
    updatedAt: choice.stamp,
  };
  const kept = template.tasks.filter(t => !skip.has(t.id));
  const ids = new Map(kept.map(t => [t.id, newId("task")]));
  const history = [{ at: choice.stamp, text: `Made from the template “${template.title}”.` }];
  const tasks: Task[] = kept.map(t => {
    const date = at(t.day);
    const deadline = at(t.deadlineDay);
    const parentId = t.parentId ? ids.get(t.parentId) : undefined;
    const task = createTask(
      {
        id: ids.get(t.id)!,
        title: t.title,
        nextAction: t.nextAction,
        notes: t.notes,
        purpose: t.purpose,
        estimate: t.estimate,
        context: t.context,
        role: t.role,
        pattern: t.pattern,
        state: t.ready ? "ready" : "inbox",
        projectId,
        deadline,
        reviewDate: t.repeat ? null : undefined,
        checklist: t.checklist.map(text => ({ id: newId("check"), text, done: false })),
        history,
        createdAt: choice.stamp,
        updatedAt: choice.stamp,
        compass: { ...emptyTaskCompass(), imperativeIds: t.imperativeIds.filter(id => activeImperatives.has(id)) },
        schedule: {
          ...emptyTaskSchedule(),
          date,
          time: date ? t.time : null,
          minutes: t.minutes,
          fixed: !!date && t.fixed,
          deadlineTime: deadline ? t.deadlineTime : null,
          reminders: t.reminders.map(r => ({ id: newId("reminder"), ...r })),
          repeat: t.repeat ? copyRepeat(t.repeat) : null,
          ...(t.repeat && date ? { repeatAnchorDate: date, repeatOccurrenceDate: date, repeatTime: t.time } : {}),
        },
      },
      choice.stamp
    );
    return {
      ...task,
      createdAt: choice.stamp,
      updatedAt: choice.stamp,
      ...(t.actionConfirmed ? {} : { actionConfirmed: false }),
      ...(parentId ? { parent: { id: parentId, suggested: false } } : {}),
      ...(t.placeId && places.has(t.placeId) ? { placeId: t.placeId } : {}),
    };
  });
  let next: Workspace = { ...workspace, projects: [...workspace.projects, project], tasks: [...workspace.tasks, ...tasks] };
  for (const outcomeId of template.outcomeIds) {
    const g = (next.goals ?? []).find(x => x.id === outcomeId);
    if (g && g.level === "outcome" && g.status === "active") next = linkProject(next, outcomeId, projectId, choice.stamp, true);
  }
  for (const l of template.lists) next = addLink(next, newId("listlink"), l.templateId, { kind: "project", id: projectId }, l.mode, choice.stamp);
  for (const t of kept)
    for (const l of t.lists) next = addLink(next, newId("listlink"), l.templateId, { kind: "task", id: ids.get(t.id)! }, l.mode, choice.stamp);
  return { workspace: next, projectId, taskCount: tasks.length };
}

// ---------------------------------------------------------------------------
// Checking a stored value (load, restore and import)

function bad(message: string): never {
  throw new Error(`projectTemplates: ${message}`);
}
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number, label: string): string => {
  if (typeof v !== "string" || v.length > max) bad(`${label} must be text up to ${max} characters.`);
  return v;
};
const day = (v: unknown, label: string): number | null => {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || Math.abs(v) > MAX_DAY) bad(`${label} must be a whole day number.`);
  return v;
};
const ids = (v: unknown, label: string): string[] => {
  if (!Array.isArray(v) || v.length > 50) bad(`${label} must be a short list.`);
  return v.map(x => str(x, 200, label));
};
const MODES = ["attached", "link"] as const;
const lists = (v: unknown, label: string): TemplateListLink[] => {
  if (!Array.isArray(v) || v.length > 50) bad(`${label} must be a short list.`);
  return v.map(x => {
    if (!isRec(x) || !MODES.includes(x.mode as ListLink["mode"])) bad(`${label} has a bad list link.`);
    return { templateId: str(x.templateId, 200, label), mode: x.mode as ListLink["mode"] };
  });
};
const FREQS = ["daily", "weekly", "monthly", "yearly", "after"];
function repeat(v: unknown, label: string): RepeatRule | null {
  if (v === null) return null;
  if (!isRec(v) || !FREQS.includes(v.freq as string)) bad(`${label} repeat is not valid.`);
  const int = (x: unknown, lo: number, hi: number) => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
  if (!int(v.interval, 1, 366)) bad(`${label} repeat interval is not valid.`);
  if (!Array.isArray(v.weekdays) || !v.weekdays.every(d => int(d, 0, 6))) bad(`${label} repeat days are not valid.`);
  if (v.monthDay !== null && !(int(v.monthDay, 1, 31) || v.monthDay === -1)) bad(`${label} repeat day of month is not valid.`);
  const nth = v.nthWeekday;
  if (nth !== null && !(isRec(nth) && (int(nth.n, 1, 5) || nth.n === -1) && int(nth.weekday, 0, 6))) bad(`${label} repeat weekday is not valid.`);
  if (v.until !== null && !isDate(v.until)) bad(`${label} repeat end is not valid.`);
  if (v.count !== null && !int(v.count, 1, 10000)) bad(`${label} repeat count is not valid.`);
  return copyRepeat(v as unknown as RepeatRule);
}
const CONTEXTS = ["anywhere", "home", "computer", "out"];
const ROLES = ["direction", "support"];
const PATTERNS = ["timely", "sustained"];
const time = (v: unknown, label: string): string | null => {
  if (v === null) return null;
  if (!isTime(v)) bad(`${label} time is not valid.`);
  return v;
};

function templateTask(v: unknown, label: string): TemplateTask {
  if (!isRec(v)) bad(`${label} is not valid.`);
  if (!CONTEXTS.includes(v.context as string)) bad(`${label} context is not valid.`);
  if (v.role !== null && !ROLES.includes(v.role as string)) bad(`${label} role is not valid.`);
  if (v.pattern !== null && !PATTERNS.includes(v.pattern as string)) bad(`${label} pattern is not valid.`);
  if (typeof v.ready !== "boolean" || typeof v.actionConfirmed !== "boolean" || typeof v.fixed !== "boolean")
    bad(`${label} has a bad switch.`);
  if (typeof v.estimate !== "number" || !Number.isFinite(v.estimate) || v.estimate < 0 || v.estimate > 24 * 60)
    bad(`${label} estimate is not valid.`);
  if (v.minutes !== null && !(typeof v.minutes === "number" && Number.isInteger(v.minutes) && v.minutes > 0 && v.minutes <= 24 * 60))
    bad(`${label} length is not valid.`);
  if (!Array.isArray(v.checklist) || v.checklist.length > 200) bad(`${label} checklist is not valid.`);
  if (!Array.isArray(v.reminders) || v.reminders.length > 10) bad(`${label} reminders are not valid.`);
  const reminders = v.reminders.map(r => {
    if (!isRec(r) || typeof r.minutesBefore !== "number" || !Number.isInteger(r.minutesBefore) || r.minutesBefore < 0 || r.minutesBefore > 60 * 24 * 60 || (r.anchor !== "slot" && r.anchor !== "deadline"))
      bad(`${label} reminder is not valid.`);
    return { minutesBefore: r.minutesBefore, anchor: r.anchor as "slot" | "deadline" };
  });
  return {
    id: str(v.id, 200, `${label} id`),
    title: str(v.title, 300, `${label} title`),
    nextAction: str(v.nextAction, 1000, `${label} next step`),
    notes: str(v.notes, 20000, `${label} notes`),
    purpose: str(v.purpose, 2000, `${label} purpose`),
    estimate: v.estimate,
    context: v.context as Context,
    role: v.role as LifeRole | null,
    pattern: v.pattern as LifePattern | null,
    ready: v.ready,
    actionConfirmed: v.actionConfirmed,
    checklist: v.checklist.map(c => str(c, 500, `${label} checklist item`)),
    day: day(v.day, `${label} day`),
    time: time(v.time, label),
    minutes: v.minutes as number | null,
    fixed: v.fixed,
    deadlineDay: day(v.deadlineDay, `${label} deadline day`),
    deadlineTime: time(v.deadlineTime, label),
    reminders,
    repeat: repeat(v.repeat, label),
    parentId: v.parentId === null ? null : str(v.parentId, 200, `${label} parent`),
    placeId: v.placeId === null ? null : str(v.placeId, 200, `${label} place`),
    imperativeIds: ids(v.imperativeIds, `${label} Imperatives`),
    lists: lists(v.lists, `${label} lists`),
  };
}

export function validateProjectTemplates(value: unknown): ProjectTemplate[] {
  if (!Array.isArray(value) || value.length > MAX_PROJECT_TEMPLATES) bad("must be a list of up to 100 templates.");
  const seen = new Set<string>();
  return value.map((v, i) => {
    const label = `template ${i + 1}`;
    if (!isRec(v)) bad(`${label} is not valid.`);
    if (!ROLES.includes(v.role as string) || !PATTERNS.includes(v.pattern as string)) bad(`${label} role or pattern is not valid.`);
    if (typeof v.labelsConfirmed !== "boolean") bad(`${label} has a bad switch.`);
    if (!Array.isArray(v.tasks) || v.tasks.length > MAX_TEMPLATE_TASKS) bad(`${label} has too many tasks.`);
    if (!Array.isArray(v.milestones) || v.milestones.length > 100) bad(`${label} milestones are not valid.`);
    const id = str(v.id, 200, `${label} id`);
    if (seen.has(id)) bad(`${label} id appears twice.`);
    seen.add(id);
    const tasks = v.tasks.map((t, j) => templateTask(t, `${label} task ${j + 1}`));
    const taskIds = new Set(tasks.map(t => t.id));
    if (taskIds.size !== tasks.length) bad(`${label} has a task id twice.`);
    return {
      id,
      title: str(v.title, 300, `${label} title`),
      outcome: str(v.outcome, 2000, `${label} outcome`),
      purpose: str(v.purpose, 2000, `${label} purpose`),
      role: v.role as LifeRole,
      pattern: v.pattern as LifePattern,
      labelsConfirmed: v.labelsConfirmed,
      imperativeIds: ids(v.imperativeIds, `${label} Imperatives`),
      outcomeIds: ids(v.outcomeIds, `${label} Outcomes`),
      milestones: v.milestones.map((m, j) => {
        if (!isRec(m)) bad(`${label} milestone ${j + 1} is not valid.`);
        return { id: str(m.id, 200, `${label} milestone`), title: str(m.title, 300, `${label} milestone`), day: day(m.day, `${label} milestone day`) };
      }),
      lists: lists(v.lists, `${label} lists`),
      // A parent that isn't in the template is dropped, never guessed.
      tasks: tasks.map(t => (t.parentId && !taskIds.has(t.parentId) ? { ...t, parentId: null } : t)),
      createdAt: str(v.createdAt, 60, `${label} created`),
      updatedAt: str(v.updatedAt, 60, `${label} updated`),
    };
  });
}
