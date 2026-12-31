/**
 * The top of Today, about now (owner, 30 Nov 2026):
 * - "Today · things to act on now": only what can be done today, a count
 *   that reaches zero.
 * - "Tidy-up": everything else from the old Needs attention, one quiet line.
 * - Next thing candidates: up to three that fit now, each with its reason.
 *   Never ranked; never chosen automatically; never a task already in Today.
 */
import { iconTitle } from "./taskIcon";
import type { Place, Task, Workspace } from "./types";
import type { AttentionKey } from "./attentionCount";
import type { TodayPlan } from "./todayPlan";
import { pastDueOffToday, todayPlan, todayTaskIds } from "./todayPlan";
import type { UpkeepItem } from "./assets";
import { contactReason, upkeepBudget, type ContactItem, type UpkeepBudget } from "./areas";
import { describeDistance, distanceMeters, placesOf } from "./places";
import { taskActiveLinks } from "./linkCheck";
import { formatCompactDuration, formatTime, minutesToTime } from "./time";

export type ActKind = "overdue" | "due" | "slipped" | "upkeep" | "place" | "contact";

export interface ActItem {
  key: string;
  kind: ActKind;
  title: string;
  /** Why it's here, in plain words: "Due today", "You're at Bunnings". */
  reason: string;
  taskId: string | null;
  upkeep: UpkeepItem | null;
  /** "Contact Di": a client job ready to offer (Areas & Upkeep). */
  contact?: ContactItem;
}

export interface Here {
  lat: number;
  lng: number;
}

/** How far away a place still counts as "near" for a Next thing candidate. */
export const NEAR_METRES = 3000;
export const MAX_CANDIDATES = 3;

function clock(minutes: number): string {
  return formatTime(minutesToTime(minutes));
}

function open(task: Task): boolean {
  return task.state !== "done" && !task.droppedAt;
}

/** The place you're at: inside a saved place's arrival distance. */
export function placeHere(places: Place[], here: Here | null): Place | null {
  if (!here) return null;
  let best: { place: Place; d: number } | null = null;
  for (const place of places) {
    const d = distanceMeters(here, place);
    if (d <= Math.max(100, place.radius) && (!best || d < best.d)) best = { place, d };
  }
  return best?.place ?? null;
}

/**
 * Today · things to act on now: overdue, a hard deadline today, a booking
 * that slipped, upkeep due, and open tasks at the place you're at. Each task
 * appears once, with the first reason that applies.
 */
export function actNowItems(
  workspace: Workspace,
  tasks: Task[],
  plan: TodayPlan,
  date: string,
  here: Here | null
): ActItem[] {
  return actNow(workspace, tasks, plan, date, here).items;
}

/** The act-now items plus the day's upkeep time (used, and the next that didn't fit). */
export function actNow(
  workspace: Workspace,
  tasks: Task[],
  plan: TodayPlan,
  date: string,
  here: Here | null
): { items: ActItem[]; budget: UpkeepBudget } {
  const out: ActItem[] = [];
  const seen = new Set<string>();
  const addTask = (task: Task, kind: ActKind, reason: string) => {
    if (seen.has(task.id) || !open(task)) return;
    seen.add(task.id);
    out.push({ key: `${kind}:${task.id}`, kind, title: iconTitle(task), reason, taskId: task.id, upkeep: null });
  };

  for (const row of plan.slipped) {
    addTask(row.task, "slipped", row.start !== null ? `Slipped · booked ${clock(row.start)}` : "Slipped");
  }
  for (const task of tasks) {
    if (task.deadline === date) addTask(task, "due", "Due today");
  }
  for (const task of pastDueOffToday(tasks, date, todayTaskIds(plan))) {
    addTask(task, "overdue", "Overdue");
  }
  // Upkeep through the day's minutes (1 Dec 2026). A job whose task is
  // already on Today or listed above shows once, as the task.
  const budget = upkeepBudget(workspace, tasks, date, here, new Set([...todayTaskIds(plan), ...seen]));
  for (const entry of budget.taken) {
    if (entry.kind === "contact") {
      out.push({
        key: entry.key,
        kind: "contact",
        title: `Contact ${entry.contact.person.name}`,
        reason: contactReason(entry.contact, date),
        taskId: null,
        upkeep: null,
        contact: entry.contact,
      });
      continue;
    }
    const item = entry.item;
    if (item.taskId) seen.add(item.taskId);
    out.push({
      key: entry.key,
      kind: "upkeep",
      title: `${item.assetName}: ${item.what}`,
      reason: item.mapPlaceId ? upkeepPlaceReason(workspace, item, here) : item.overdue ? "Upkeep overdue" : "Upkeep due",
      taskId: null,
      upkeep: item,
    });
  }
  const at = placeHere(placesOf(workspace), here);
  if (at) {
    for (const task of tasks) {
      if (task.placeId === at.id) addTask(task, "place", `You're at ${at.name}`);
    }
  }
  return { items: out, budget };
}

function upkeepPlaceReason(workspace: Workspace, item: UpkeepItem, here: Here | null): string {
  const place = placesOf(workspace).find(p => p.id === item.mapPlaceId);
  const at = placeHere(placesOf(workspace), here);
  const where = place && at?.id === place.id ? `You're at ${place.name}` : place ? `Booked at ${place.name} today` : "";
  return [where, item.detail, `${item.minutes} min`].filter(Boolean).join(" · ");
}

/**
 * The Today count for places without the page (the home screen widget). Same
 * items as the page; "You're at …" only when a position is given.
 */
export function actNowCount(workspace: Workspace, tasks: Task[], date: string, minute: number, here: Here | null = null): number {
  return actNowItems(workspace, tasks, todayPlan(workspace, tasks, date, minute), date, here).length;
}

/** Tidy-up: the rest of the old Needs attention, which can wait. */
export const TIDY_UP_KEYS: AttentionKey[] = ["review", "linkcheck", "weekly", "sort", "unplaced", "claude"];

export function tidyUpCount(counts: Record<AttentionKey, number>): number {
  return TIDY_UP_KEYS.reduce((sum, key) => sum + (counts[key] ?? 0), 0);
}

export interface Candidate {
  task: Task;
  kind: "booked" | "near" | "fits";
  reason: string;
}

/**
 * Up to three tasks that fit now, each with its reason. Grouped by kind
 * (booked next, near you, fits your free time), never scored or ranked.
 * Tasks already in "Today · things to act on now" are left out, so nothing
 * shows twice. A booking may be offered; the owner still has to pick it.
 */
export function nextCandidates(args: {
  plan: TodayPlan;
  pool: Task[];
  places: Place[];
  here: Here | null;
  minute: number;
  /** End of the planned day (minutes), for free time when nothing else is booked. */
  dayEnd: number;
  exclude: Set<string>;
}): Candidate[] {
  const { plan, pool, places, here, minute, dayEnd, exclude } = args;
  const out: Candidate[] = [];
  const taken = new Set(exclude);
  const add = (c: Candidate) => {
    if (out.length >= MAX_CANDIDATES || taken.has(c.task.id) || !open(c.task)) return;
    taken.add(c.task.id);
    out.push(c);
  };

  const booked = plan.agenda.find(
    e => e.kind === "item" && e.fixed && !e.done && !e.slipped && e.row.start !== null && e.row.start > minute
  );
  const nextStart = booked && booked.kind === "item" ? booked.row.start! : null;
  if (booked && booked.kind === "item") {
    add({ task: booked.row.task, kind: "booked", reason: `Booked next, ${clock(booked.row.start!)}` });
  }

  if (here) {
    const at = placeHere(places, here);
    const near = places
      .filter(place => place.id !== at?.id)
      .map(place => ({ place, d: distanceMeters(here, place) }))
      .filter(x => x.d <= NEAR_METRES);
    for (const task of pool) {
      const hit = near.find(x => x.place.id === task.placeId);
      if (hit) add({ task, kind: "near", reason: `Near ${hit.place.name}, ${describeDistance(hit.d)} away` });
      if (out.length >= 2) break;
    }
  }

  const free = (nextStart ?? dayEnd) - minute;
  if (free >= 10) {
    const until = nextStart !== null ? ` before ${clock(nextStart)}` : " left today";
    for (const task of pool) {
      if (task.estimate > 0 && task.estimate <= free) {
        add({ task, kind: "fits", reason: `Fits your ${formatCompactDuration(free)} free${until}` });
      }
    }
  }
  return out;
}

/** Free minutes from now until the next booking (or the end of the planned day), and what ends it. */
export function freeNow(plan: TodayPlan, minute: number, dayEnd: number): { minutes: number; until: string } {
  const booked = plan.agenda.find(
    e => e.kind === "item" && e.fixed && !e.done && !e.slipped && e.row.start !== null && e.row.start > minute
  );
  const nextStart = booked && booked.kind === "item" ? booked.row.start! : null;
  return {
    minutes: Math.max(0, (nextStart ?? dayEnd) - minute),
    until: nextStart !== null ? `before ${clock(nextStart)}` : "left today",
  };
}

export interface TaskContext {
  /** Only the tags that apply: no "No place" or "No Imperative". */
  tags: { kind: "time" | "place" | "imperative"; text: string }[];
  /** Serves an active Imperative: the green bar. */
  green: boolean;
}

/**
 * What a Next thing or Pool task means right now (owner, 30 Nov 2026): how it
 * fits your free time, where it is, and the Imperative it serves. Shown so
 * choosing is informed; never used to sort or score.
 */
export function taskContext(
  task: Task,
  workspace: Workspace,
  free: { minutes: number; until: string },
  here: Here | null
): TaskContext {
  const tags: TaskContext["tags"] = [];
  if (task.estimate > 0) {
    const about = `About ${formatCompactDuration(task.estimate)}`;
    if (free.minutes >= 10) {
      const word = task.estimate <= free.minutes ? "fits your" : "more than your";
      tags.push({ kind: "time", text: `${about} · ${word} ${formatCompactDuration(free.minutes)} free ${free.until}` });
    } else tags.push({ kind: "time", text: about });
  }
  const place = task.placeId ? placesOf(workspace).find(p => p.id === task.placeId) : undefined;
  if (place) {
    const d = here ? distanceMeters(here, place) : null;
    tags.push({
      kind: "place",
      text: d === null ? place.name : d <= Math.max(100, place.radius) ? `${place.name} · you're here` : `${place.name} · ${describeDistance(d)}`,
    });
  }
  const ids = taskActiveLinks(task, workspace);
  const imperative = ids.length ? (workspace.imperatives ?? []).find(i => i.id === ids[0]) : undefined;
  if (imperative) tags.push({ kind: "imperative", text: `Imperative: ${imperative.title}` });
  return { tags, green: ids.length > 0 };
}
