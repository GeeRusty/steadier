/**
 * Areas & Upkeep: periodic jobs at places (owner-approved 1 Dec 2026).
 *
 * A place (a client's house, my home, the Kingston shack) holds areas
 * (carpets, windows, kitchen), and each area holds jobs. A job is a service
 * plan on the area: it comes round every N days, weeks or months, counted
 * from when it was done (the default) or on set dates. There's no second
 * scheduler: due dates come from planStatus() in assets.ts.
 *
 * Client jobs charged separately (`offered`, "To offer") are offered, not
 * booked: upcoming → follow-up → booked → completed, and every step is the
 * owner's tap. Included extras at client places belong to the visit (see
 * work.ts) and never reach Today on their own. A job coming due only puts
 * "Contact Di" in Today (the call's time); the work takes time once booked.
 *
 * Today gets upkeep through a daily time budget (45 min unless set): jobs in
 * due-date order until the next one doesn't fit, then one quiet line naming
 * it. A place's jobs only reach Today on days you're there or have a booking
 * there; contact suggestions are not held to a place.
 */
import type { Asset, AssetServicePlan, Task, Workspace, WorkspaceContact } from "./types";
import {
  addDaysTo,
  addEvery,
  assetsOf,
  areasOf,
  daysBetween,
  dueInText,
  everyText,
  clockEntries,
  isClientPlace,
  jobEvery,
  lastDoneEntry,
  planChip,
  planStatus,
  shortDate,
  siteOf,
  slotAfter,
  upkeepDue,
  type PlanStatus,
  type UpkeepItem,
} from "./assets";
import { distanceMeters, placesOf } from "./places";
import { normalizeContactInput, updateContact } from "./people";

export const DEFAULT_UPKEEP_MINUTES = 45;
export const DEFAULT_OFFER = { leadDays: 21, callMinutes: 10 } as const;
/** For own places on set dates, a missed date is raised this long before the next one. */
export const MISSED_LEAD_DAYS = 21;
/** "No answer": try again in this many days (as People & Follow-ups does). */
export const NO_ANSWER_DAYS = 2;
/** Upcoming client jobs show (faded) under To offer this long before their offer opens. */
export const UPCOMING_SHOWN_DAYS = 14;

export const AREAS_INFO =
  "Periodic jobs at your places and your clients' places. Each job comes round every so many days, weeks or months, counted from when it was done or on set dates. Client jobs are offered first and only take time in your day once booked.";

export function upkeepMinutesPerDay(workspace: Workspace): number {
  return workspace.planning?.upkeepMinutesPerDay ?? DEFAULT_UPKEEP_MINUTES;
}
export function offerOf(plan: AssetServicePlan) {
  return plan.offer ?? DEFAULT_OFFER;
}
export function personOf(workspace: Workspace, place: Asset | null): WorkspaceContact | null {
  if (!place?.personId) return null;
  return (workspace.people ?? []).find(p => p.id === place.personId) ?? null;
}

// ---------------------------------------------------------------------------
// One job, read for the screen

export type JobStage = "upcoming" | "follow-up" | "booked";

export interface JobView {
  key: string;
  site: Asset;
  area: Asset;
  plan: AssetServicePlan;
  status: PlanStatus;
  client: boolean;
  /** To offer jobs at client places only; null otherwise and when paused. */
  stage: JobStage | null;
  /** A client job charged separately (To offer). */
  offered: boolean;
  /** Time since the cycle started ÷ the interval, unclamped (1.5 = half an interval overdue). */
  ratio: number | null;
  /** Client jobs: the day the offer opens (due date − lead). */
  offerFrom: string | null;
  /** Grey chip, only when near due or overdue. */
  chip: string | null;
  /** "Every 6 weeks · counts from last done · 30 min" */
  every: string;
  /** "4 of 6 weeks", or null before the first count. */
  progressText: string | null;
  /** 0–1 through the cycle, for the quiet fill bar. */
  progress: number | null;
  /** "Last done 3 Nov (4 weeks ago)", or "Not done here yet" (a start date is never shown as a Done). */
  lastText: string | null;
  /** The open booked task, when booked. */
  task: Task | null;
}

/** "5½ of 6 months", "4 of 6 weeks", "10 of 14 days". */
export function progressText(elapsedDays: number, plan: AssetServicePlan): string | null {
  const every = jobEvery(plan);
  if (!every) return null;
  const total = every.n;
  const unit = every.unit;
  const days = Math.max(0, elapsedDays);
  let done: string;
  if (unit === "days") done = String(Math.min(days, 9999));
  else if (unit === "weeks") done = String(Math.floor(days / 7));
  else {
    const halves = Math.floor((days / 30.44) * 2);
    done = `${Math.floor(halves / 2)}${halves % 2 ? "½" : ""}`;
  }
  return `${done} of ${total} ${unit === "days" || total !== 1 ? unit : unit.slice(0, -1)}`;
}

function agoText(date: string, today: string): string {
  const d = daysBetween(date, today);
  if (d <= 0) return "today";
  if (d < 14) return `${d} day${d === 1 ? "" : "s"} ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  const months = Math.floor(d / 30.44);
  return `${months} month${months === 1 ? "" : "s"} ago`;
}

export function jobView(workspace: Workspace, site: Asset, area: Asset, plan: AssetServicePlan, today: string): JobView {
  const status = planStatus(area, plan, today);
  const client = isClientPlace(workspace, site);
  const every = jobEvery(plan);
  const task = plan.taskId ? workspace.tasks.find(t => t.id === plan.taskId && t.state !== "done" && !t.droppedAt) ?? null : null;
  // Where this cycle started: the previous set date, or the last done (or skipped) date.
  let start: string | null = null;
  if (status.nextDate && every) {
    if (plan.countsFrom === "set-dates") {
      const prev = addEvery(status.nextDate, every, -1);
      start = plan.startDate && prev >= plan.startDate ? prev : status.last?.date ?? null;
    } else {
      const latest = clockEntries(area, plan.id)[0];
      start = latest ? (latest.outcome ? latest.slot ?? latest.date : latest.date) : plan.startDate;
    }
  }
  const total = start && status.nextDate ? Math.max(1, daysBetween(start, status.nextDate)) : null;
  const elapsed = start ? daysBetween(start, today) : null;
  const offered = client && plan.offered === true;
  const offerFrom = offered && status.nextDate ? addDaysTo(status.nextDate, -offerOf(plan).leadDays) : null;
  let stage: JobStage | null = null;
  if (offered && status.state !== "paused" && status.nextDate) stage = task ? "booked" : today >= offerFrom! ? "follow-up" : "upcoming";
  const done = lastDoneEntry(area, plan.id);
  const parts = [
    every ? `Every ${everyText(every)}` : "",
    plan.countsFrom === "set-dates" && plan.startDate ? `on set dates from ${shortDate(plan.startDate, today)}` : "counts from last done",
    plan.minutes ? minutesText(plan.minutes) : "",
  ].filter(Boolean);
  return {
    key: `${area.id}:${plan.id}`,
    site,
    area,
    plan,
    status,
    client,
    stage,
    offerFrom,
    // Client jobs in follow-up show how long is left, since that's when to offer.
    chip: status.state === "paused" ? null : stage === "follow-up" && status.nextDate ? dueInText(status.nextDate, today) : planChip(area, status, today),
    every: parts.join(" · "),
    progressText: elapsed !== null && total !== null ? progressText(elapsed, plan) : null,
    progress: elapsed !== null && total !== null ? Math.max(0, Math.min(1, elapsed / total)) : null,
    offered,
    ratio: elapsed !== null && total !== null ? elapsed / total : null,
    lastText: done
      ? `Last done ${shortDate(done.date, today)} (${agoText(done.date, today)})`
      : plan.startDate && plan.countsFrom !== "set-dates"
        ? `Counting from ${shortDate(plan.startDate, today)} · not done here yet`
        : "Not done here yet",
    task,
  };
}

export function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Places (type "place") that have areas, active only. */
export function placesWithAreas(workspace: Workspace): Asset[] {
  return assetsOf(workspace).filter(a => a.type === "place" && a.status === "active" && areasOf(workspace, a.id).length > 0);
}

/** Every job at a place, area by area. */
export function jobsAt(workspace: Workspace, site: Asset, today: string): { area: Asset; jobs: JobView[] }[] {
  return areasOf(workspace, site.id)
    .filter(a => a.status === "active")
    .map(area => ({ area, jobs: area.plans.map(plan => jobView(workspace, site, area, plan, today)) }));
}

/** All jobs at active places. */
export function allJobs(workspace: Workspace, today: string): JobView[] {
  return assetsOf(workspace)
    .filter(a => a.type === "place" && a.status === "active")
    .flatMap(site => jobsAt(workspace, site, today).flatMap(g => g.jobs));
}

/** The soonest chip at a place, for its card. */
export function placeChip(workspace: Workspace, site: Asset, today: string): string | null {
  const jobs = jobsAt(workspace, site, today)
    .flatMap(g => g.jobs)
    .filter(j => j.chip && j.status.nextDate)
    .sort((a, b) => a.status.nextDate!.localeCompare(b.status.nextDate!));
  return jobs[0]?.chip ?? null;
}

/** "Next: Kitchen, 15 Dec" for a place card. */
export function placeNextText(workspace: Workspace, site: Asset, today: string): string | null {
  const next = jobsAt(workspace, site, today)
    .flatMap(g => g.jobs)
    .filter(j => j.status.nextDate && j.status.state !== "paused")
    .sort((a, b) => a.status.nextDate!.localeCompare(b.status.nextDate!))[0];
  return next ? `Next: ${next.area.name}, ${shortDate(next.status.nextDate!, today)}` : null;
}

/**
 * The regular visits at a place, read live from repeating tasks at its map
 * place (never copied): "Di cleaning on to 2pm · weekly".
 */
export function regularVisits(workspace: Workspace, site: Asset): Task[] {
  if (!site.mapPlaceId) return [];
  return workspace.tasks.filter(t => t.placeId === site.mapPlaceId && t.schedule.repeat && t.state !== "done" && !t.droppedAt);
}

// ---------------------------------------------------------------------------
// Client offers

export interface OfferItem {
  key: string;
  job: JobView;
  person: WorkspaceContact;
  /** Follow-up and the person isn't put off to a later date. */
  ready: boolean;
  /** People & Follow-ups' next contact date, when it's later than today. */
  checkBack: string | null;
}

/**
 * The To offer list: client jobs in follow-up (ready, or put off with Check
 * back), and upcoming ones whose offer opens within two weeks (faded).
 */
export function offers(workspace: Workspace, today: string): OfferItem[] {
  const out: OfferItem[] = [];
  for (const job of allJobs(workspace, today)) {
    if (!job.offered || !job.stage || job.stage === "booked") continue;
    const person = personOf(workspace, job.site);
    if (!person || person.status !== "active") continue;
    if (job.stage === "upcoming" && (!job.offerFrom || daysBetween(today, job.offerFrom) > UPCOMING_SHOWN_DAYS)) continue;
    const checkBack = person.nextContactDate && person.nextContactDate > today ? person.nextContactDate : null;
    out.push({ key: `offer:${job.key}`, job, person, ready: job.stage === "follow-up" && !checkBack, checkBack });
  }
  return out.sort((a, b) => (a.job.status.nextDate ?? "").localeCompare(b.job.status.nextDate ?? ""));
}

/** One "Contact Di" per person, covering every job ready to offer. */
export interface ContactItem {
  key: string;
  person: WorkspaceContact;
  offers: OfferItem[];
  /** The earliest due date among them. */
  dueDate: string;
  minutes: number;
}

export function contactItems(workspace: Workspace, today: string): ContactItem[] {
  const byPerson = new Map<string, OfferItem[]>();
  for (const offer of offers(workspace, today)) {
    if (!offer.ready) continue;
    byPerson.set(offer.person.id, [...(byPerson.get(offer.person.id) ?? []), offer]);
  }
  return [...byPerson.values()].map(list => ({
    key: `contact:${list[0].person.id}`,
    person: list[0].person,
    offers: list,
    dueDate: list.map(o => o.job.status.nextDate!).sort()[0],
    minutes: Math.max(...list.map(o => offerOf(o.job.plan).callMinutes)),
  }));
}

/** "Carpets due 12 Dec · about 10 min" */
export function contactReason(item: ContactItem, today: string): string {
  const what = item.offers.map(o => `${o.job.area.name.toLowerCase() === o.job.plan.name.toLowerCase() ? o.job.plan.name : o.job.area.name}`);
  return `${what.join(", ")} due ${shortDate(item.dueDate, today)} · about ${minutesText(item.minutes)}`;
}

function contactInput(person: WorkspaceContact, patch: { lastContactDate?: string | null; nextContactDate?: string | null }) {
  return normalizeContactInput({
    name: person.name,
    relationship: person.relationship,
    context: person.context,
    lastContactDate: patch.lastContactDate !== undefined ? patch.lastContactDate : person.lastContactDate,
    nextContactDate: patch.nextContactDate !== undefined ? patch.nextContactDate : person.nextContactDate,
    ...(person.birthdayMonthDay !== undefined ? { birthdayMonthDay: person.birthdayMonthDay } : {}),
  });
}

/**
 * Check back on a date (People & Follow-ups' next contact date). The jobs'
 * last-done dates and cycles are not touched.
 */
export function checkBack(workspace: Workspace, personId: string, on: string, at: string): Workspace {
  const person = (workspace.people ?? []).find(p => p.id === personId);
  if (!person) return workspace;
  const input = contactInput(person, { nextContactDate: on });
  return input ? updateContact(workspace, personId, input, at) : workspace;
}
/** No answer: try again in two days. */
export function noAnswer(workspace: Workspace, personId: string, today: string, at: string): Workspace {
  return checkBack(workspace, personId, addDaysTo(today, NO_ANSWER_DAYS), at);
}
/** Called: last contact today, any put-off date cleared. */
export function called(workspace: Workspace, personId: string, today: string, at: string): Workspace {
  const person = (workspace.people ?? []).find(p => p.id === personId);
  if (!person) return workspace;
  const input = contactInput(person, { lastContactDate: today, nextContactDate: null });
  return input ? updateContact(workspace, personId, input, at) : workspace;
}

// ---------------------------------------------------------------------------
// Weekly reset suggestions (dashed; nothing written without a tap)

export interface MissedSuggestion {
  key: string;
  job: JobView;
  /** The open set date that passed. */
  slot: string;
}

/**
 * A set date that passed undone, once the next set date's window opens:
 * "Missed 15 Jan – Mark missed · Do now · Skip". Never closed automatically.
 */
export function missedSuggestions(workspace: Workspace, today: string): MissedSuggestion[] {
  const out: MissedSuggestion[] = [];
  for (const job of allJobs(workspace, today)) {
    const every = jobEvery(job.plan);
    const slot = job.status.nextDate;
    if (job.plan.countsFrom !== "set-dates" || !every || !slot || !job.plan.startDate || job.status.state === "paused") continue;
    if (today <= slot) continue;
    const following = slotAfter(job.plan.startDate, every, slot);
    const lead = job.client ? offerOf(job.plan).leadDays : MISSED_LEAD_DAYS;
    if (today >= addDaysTo(following, -lead)) out.push({ key: `missed:${job.key}:${slot}`, job, slot });
  }
  return out;
}

/** Paused jobs whose planned resume date has come: offered, never resumed on their own. */
export function resumeSuggestions(workspace: Workspace, today: string): JobView[] {
  return allJobs(workspace, today).filter(j => j.plan.pausedOn && j.plan.resumeOn && j.plan.resumeOn <= today);
}

// ---------------------------------------------------------------------------
// Today: the daily upkeep time

export interface Here {
  lat: number;
  lng: number;
}

export type BudgetEntry =
  | { kind: "upkeep"; key: string; minutes: number; dueDate: string | null; item: UpkeepItem }
  | { kind: "contact"; key: string; minutes: number; dueDate: string | null; contact: ContactItem };

export interface UpkeepBudget {
  budget: number;
  used: number;
  taken: BudgetEntry[];
  /** The first that didn't fit, for the quiet "Next:" line. */
  next: BudgetEntry | null;
  /** How many more wait in Areas & Upkeep. */
  waiting: number;
}

function atMapPlace(workspace: Workspace, mapPlaceId: string, here: Here | null): boolean {
  if (!here) return false;
  const place = placesOf(workspace).find(p => p.id === mapPlaceId);
  return !!place && distanceMeters(here, place) <= Math.max(100, place.radius);
}

function bookedThere(tasks: Task[], mapPlaceId: string, date: string): boolean {
  return tasks.some(t => t.placeId === mapPlaceId && t.schedule.date === date && t.state !== "done" && !t.droppedAt);
}

export function entryTitle(entry: BudgetEntry): string {
  return entry.kind === "contact" ? `Contact ${entry.contact.person.name}` : `${entry.item.assetName}: ${entry.item.what}`;
}

/**
 * What upkeep Today offers: in due-date order (undated last) until the next
 * one doesn't fit the day's minutes. The first one is always offered, so a
 * job longer than the whole budget can't wait for ever.
 * `skipTaskIds`: tasks already on Today, so a job with its task there
 * doesn't show twice.
 */
export function upkeepBudget(
  workspace: Workspace,
  tasks: Task[],
  date: string,
  here: Here | null,
  skipTaskIds: Set<string> = new Set()
): UpkeepBudget {
  const budget = upkeepMinutesPerDay(workspace);
  const entries: BudgetEntry[] = [];
  for (const item of upkeepDue(workspace, date)) {
    if (item.taskId) {
      const task = tasks.find(t => t.id === item.taskId);
      if (task && task.state !== "done" && !task.droppedAt && skipTaskIds.has(task.id)) continue;
    }
    // A place's jobs: only on days you're there or have a booking there.
    if (item.mapPlaceId && !atMapPlace(workspace, item.mapPlaceId, here) && !bookedThere(tasks, item.mapPlaceId, date)) continue;
    entries.push({ kind: "upkeep", key: `upkeep:${item.key}`, minutes: item.minutes, dueDate: item.dueDate, item });
  }
  for (const contact of contactItems(workspace, date)) {
    entries.push({ kind: "contact", key: contact.key, minutes: contact.minutes, dueDate: contact.dueDate, contact });
  }
  entries.sort((a, b) => (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31"));
  const taken: BudgetEntry[] = [];
  let used = 0;
  let next: BudgetEntry | null = null;
  for (const entry of entries) {
    if (taken.length === 0 || used + entry.minutes <= budget) {
      taken.push(entry);
      used += entry.minutes;
      continue;
    }
    next = entry;
    break;
  }
  return { budget, used, taken, next, waiting: entries.length - taken.length };
}

/** A job as an Upkeep item, for Book (an editable task draft linked to the job). */
export function jobItem(job: JobView): UpkeepItem {
  return {
    key: `plan:${job.area.id}:${job.plan.id}`,
    assetId: job.area.id,
    assetName: job.site.name,
    kind: "service",
    refId: job.plan.id,
    what: job.plan.name,
    detail: job.chip ?? "",
    overdue: job.status.state === "overdue",
    dueDate: job.status.nextDate,
    taskId: job.task?.id ?? null,
    listTemplateId: job.plan.listTemplateId,
    minutes: job.plan.minutes ?? 30,
    mapPlaceId: job.site.mapPlaceId ?? null,
  };
}
