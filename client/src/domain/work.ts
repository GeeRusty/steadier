/**
 * Work: service plans for contract cleaning (owner-approved 2 Dec 2026).
 *
 * Built on Areas & Upkeep, never beside it: a client place (a place with a
 * person set) holds rooms (areas), each room has its every-visit
 * specification (`spec`) and its periodic jobs (service plans). Due dates
 * still come only from planStatus() in assets.ts.
 *
 * Three kinds of work:
 *  - regular: the room's every-visit specification, ticked a room at a time
 *    or all at once;
 *  - included extras: periodic jobs that belong to the visit (the default);
 *  - To offer: jobs charged separately (`offered`), which go through the
 *    existing offer flow and are never done from a visit card.
 *
 * A visit is worked on a draft kept on the phone (lib/visitDrafts.ts), so a
 * call, a crash or no signal loses nothing. Nothing in the workspace changes
 * until Save visit, which writes one "visit" entry on the place (with the
 * names and intervals as they were that day) and one entry per extra the
 * owner marked. Entry ids come from the visit id, so sending the same visit
 * twice changes nothing, and two visits on one day stay separate.
 *
 * Everything else here is advisory: the Weekly reset lines and the spread
 * suggestion change nothing until the owner taps.
 */
import type { Asset, AssetLogEntry, JobEvery, Task, VisitExtraOutcome, VisitRecord, VisitStatus, Workspace } from "./types";
import type { TaskPhoto } from "./photos";
import {
  addAsset,
  addDaysTo,
  addEvery,
  addLogEntry,
  addPlan,
  areasOf,
  assetsOf,
  daysBetween,
  dueInText,
  editPlan,
  editWorkFields,
  everyText,
  findAsset,
  historyUse,
  isClientPlace,
  jobEvery,
  lastDoneEntry,
  MAX_LOG_PHOTOS,
  newAsset,
  planEntries,
  shortDate,
} from "./assets";
import { checkBack, jobsAt, personOf, regularVisits, type JobView } from "./areas";
import { completeTask, nextOccurrenceDates, skipOccurrence } from "./engine";

/** Extra time per visit when none is set (owner decision 2, 2 Dec 2026). */
export const DEFAULT_EXTRA_MINUTES = 30;
/** Minutes counted for a job with no time set. */
export const DEFAULT_JOB_MINUTES = 15;
/** Left out at this many visits in a row: first next time (owner decision 2, refinements). */
export const HOLD_OVER_VISITS = 2;
/** No repeating visit: extras due within this many days show. */
export const NO_VISIT_HORIZON_DAYS = 7;
/** The Weekly reset looks at this many recent visits. */
export const SHORTFALL_VISITS = 4;
/** A draft older than this is offered for discard in the Weekly reset. */
export const OLD_DRAFT_DAYS = 7;
/** A quiet note shows when asset history is this full. */
export const HISTORY_WARN_SHARE = 0.8;
/** Reasons offered for a room or extra not done. */
export const NOT_DONE_REASONS = ["Couldn't get in", "Out of time", "Client asked"] as const;
export const OUT_OF_TIME = "Out of time";

export const WORK_INFO =
  "Your cleaning clients: each house, its rooms, what's done every visit and the extras that come round. Open a visit's service card to work through it; nothing is saved until Save visit.";

// ---------------------------------------------------------------------------
// Places and visit times

/** Client places (a person set), active, by name. */
export function workPlaces(workspace: Workspace): Asset[] {
  return assetsOf(workspace)
    .filter(a => a.type === "place" && a.status === "active" && isClientPlace(workspace, a))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The place's regular visit: the first repeating task at its map place. */
export function visitTask(workspace: Workspace, site: Asset): Task | null {
  return regularVisits(workspace, site)[0] ?? null;
}

function consumed(task: Task): number {
  return task.schedule.completions.length + task.schedule.skipped.length;
}

/** The open visit's date, and the next visit after `day`. */
export function visitDays(workspace: Workspace, site: Asset, day: string): { open: string | null; next: string | null } {
  const task = visitTask(workspace, site);
  const open = task?.schedule.date ?? null;
  if (!task || !open) return { open, next: null };
  if (open > day) return { open, next: open };
  return { open, next: nextOccurrenceDates(task, day, consumed(task) + 1)?.date ?? null };
}

/** The next `count` visit days from `from` (or weekly from `from` with no repeating visit). */
export function upcomingVisitDays(workspace: Workspace, site: Asset, from: string, count: number): string[] {
  const out: string[] = [];
  const task = visitTask(workspace, site);
  let day = task?.schedule.date && task.schedule.date >= from ? task.schedule.date : null;
  if (!task) {
    for (let i = 0; i < count; i++) out.push(addDaysTo(from, 7 * i));
    return out;
  }
  if (day) out.push(day);
  let cursor = day ?? from;
  let guard = 0;
  while (out.length < count && guard++ < count * 4) {
    const next = nextOccurrenceDates(task, cursor, consumed(task) + out.length + 1)?.date ?? null;
    if (!next || next <= cursor) break;
    if (next >= from) out.push(next);
    cursor = next;
  }
  return out;
}

export interface VisitTime {
  /** The whole visit, when known (set here, else the visit task's planned length). */
  minutes: number | null;
  extraMinutes: number;
  /** minutes − extra, when the visit length is known. */
  regularMinutes: number | null;
}
export function visitTime(workspace: Workspace, site: Asset): VisitTime {
  const minutes = site.visit?.minutes ?? visitTask(workspace, site)?.schedule.minutes ?? null;
  const extraMinutes = site.visit?.extraMinutes ?? DEFAULT_EXTRA_MINUTES;
  return { minutes, extraMinutes, regularMinutes: minutes !== null ? minutes - extraMinutes : null };
}

// ---------------------------------------------------------------------------
// Visit history

export interface SavedVisit {
  entry: AssetLogEntry;
  record: VisitRecord;
}
/** Saved visits at a place, newest first. */
export function visitsAt(site: Asset): SavedVisit[] {
  return site.logs
    .filter(l => l.kind === "visit" && l.visit)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map(entry => ({ entry, record: entry.visit! }));
}

const LEFT_OUT: readonly VisitExtraOutcome[] = ["didnt-fit", "not-done"];

/**
 * How many visits in a row (before `day`) left this job out, read from the
 * saved visits. A Done since then (from anywhere) starts the count again.
 */
export function heldOver(site: Asset, area: Asset, planId: string, day: string): number {
  const done = lastDoneEntry(area, planId)?.date ?? null;
  let n = 0;
  for (const v of visitsAt(site)) {
    if (v.entry.date >= day || v.record.status !== "done") continue;
    if (done && done >= v.entry.date) break;
    const x = v.record.extras.find(e => e.planId === planId);
    if (!x || !LEFT_OUT.includes(x.outcome)) break;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Choosing the extras for a visit

export interface ExtraPick {
  job: JobView;
  minutes: number;
  /** In words, never a score: "set date 15 Dec", "held over 2 visits", "overdue 7 days". */
  reason: string;
  /** 0 set date, 1 held over, 2 the rest. */
  group: 0 | 1 | 2;
  heldOver: number;
}
export interface VisitPlan {
  day: string;
  nextVisit: string | null;
  budget: number;
  used: number;
  chosen: ExtraPick[];
  didntFit: ExtraPick[];
}

function checkedOn(area: Asset, planId: string, day: string): boolean {
  return planEntries(area, planId).some(l => l.outcome === "checked" && l.date === day);
}

/** Included extras at the place that count for a visit on `day`, with their reasons. */
export function extraCandidates(workspace: Workspace, site: Asset, day: string): { picks: ExtraPick[]; nextVisit: string | null } {
  const { next } = visitDays(workspace, site, day);
  const horizonOk = (date: string) => (next ? date < next : date <= addDaysTo(day, NO_VISIT_HORIZON_DAYS));
  const picks: ExtraPick[] = [];
  for (const { area, jobs } of jobsAt(workspace, site, day)) {
    for (const job of jobs) {
      if (job.offered || job.status.state === "paused" || checkedOn(area, job.plan.id, day)) continue;
      const due = job.status.nextDate;
      const notStarted = job.status.state === "not-started";
      if (!notStarted && (!due || !horizonOk(due))) continue;
      const held = heldOver(site, area, job.plan.id, day);
      const setDate = job.plan.countsFrom === "set-dates" && !!due;
      const group: ExtraPick["group"] = setDate ? 0 : held >= HOLD_OVER_VISITS ? 1 : 2;
      const reason =
        group === 0
          ? `set date ${shortDate(due!, day)}`
          : group === 1
            ? `held over ${held} visits`
            : notStarted
              ? "not done here yet"
              : due! > day && next && due! < next
                ? "due before next visit"
                : dueInText(due!, day);
      picks.push({ job, minutes: job.plan.minutes ?? DEFAULT_JOB_MINUTES, reason, group, heldOver: held });
    }
  }
  const ratio = (p: ExtraPick) => (p.job.status.state === "not-started" ? 1 : p.job.ratio ?? 0);
  const date = (p: ExtraPick) => p.job.status.nextDate ?? day;
  picks.sort(
    (a, b) =>
      a.group - b.group ||
      (a.group === 0 ? date(a).localeCompare(date(b)) : 0) ||
      (a.group === 1 ? b.heldOver - a.heldOver : 0) ||
      (a.group === 2 ? ratio(b) - ratio(a) : 0) ||
      date(a).localeCompare(date(b)) ||
      a.job.key.localeCompare(b.job.key)
  );
  return { picks, nextVisit: next };
}

/**
 * The extras for a visit: in order (set dates, then held over, then how far
 * past due against their own interval), taking each one that still fits the
 * visit's extra time and carrying on past any that don't, so smaller jobs
 * still get done. The first is always taken, so a long job can't wait for ever.
 */
export function visitPlan(workspace: Workspace, site: Asset, day: string): VisitPlan {
  const { picks, nextVisit } = extraCandidates(workspace, site, day);
  const budget = visitTime(workspace, site).extraMinutes;
  const chosen: ExtraPick[] = [];
  const didntFit: ExtraPick[] = [];
  let used = 0;
  for (const p of picks) {
    if (chosen.length === 0 || used + p.minutes <= budget) {
      chosen.push(p);
      used += p.minutes;
    } else didntFit.push(p);
  }
  return { day, nextVisit, budget, used, chosen, didntFit };
}

// ---------------------------------------------------------------------------
// The visit draft (kept on the phone; pure helpers here)

/** A photo in a draft: uploaded (`photo`), or waiting on the phone for signal. */
export interface DraftPhoto {
  id: string;
  photo?: TaskPhoto;
  waiting?: true;
}
export interface DraftMark {
  reason?: string;
  note?: string;
  photos?: DraftPhoto[];
}
export interface VisitDraft {
  v: 1;
  visitId: string;
  placeId: string;
  date: string;
  startedAt: string;
  updatedAt: string;
  rooms: Record<string, { done: boolean } & DraftMark>;
  extras: Record<string, { areaId: string; outcome: "done" | "checked" | "not-done" } & DraftMark>;
  /** Jobs the owner pulled onto the card (from Didn't fit or Show all). */
  added: string[];
  /** The card's choice when it was opened, kept so it doesn't shift while working. */
  chosen: string[];
  didntFit: string[];
  note: string;
  photos: DraftPhoto[];
  problems: { id: string; text: string; photos: DraftPhoto[] }[];
}

export function newVisitId(): string {
  const raw = typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `visit-${raw}`;
}

export function newDraft(workspace: Workspace, site: Asset, day: string, visitId: string, at: string): VisitDraft {
  const plan = visitPlan(workspace, site, day);
  return {
    v: 1,
    visitId,
    placeId: site.id,
    date: day,
    startedAt: at,
    updatedAt: at,
    rooms: {},
    extras: {},
    added: [],
    chosen: plan.chosen.map(p => p.job.plan.id),
    didntFit: plan.didntFit.map(p => p.job.plan.id),
    note: "",
    photos: [],
    problems: [],
  };
}

const touch = (d: VisitDraft, at: string): VisitDraft => ({ ...d, updatedAt: at });

export function markRoom(draft: VisitDraft, areaId: string, done: boolean, at: string, mark: DraftMark = {}): VisitDraft {
  return touch({ ...draft, rooms: { ...draft.rooms, [areaId]: { done, ...mark } } }, at);
}
export function markAllRooms(draft: VisitDraft, areaIds: string[], at: string): VisitDraft {
  const rooms = { ...draft.rooms };
  for (const id of areaIds) rooms[id] = { done: true };
  return touch({ ...draft, rooms }, at);
}
export function markExtra(
  draft: VisitDraft,
  planId: string,
  areaId: string,
  outcome: "done" | "checked" | "not-done" | null,
  at: string,
  mark: DraftMark = {}
): VisitDraft {
  const extras = { ...draft.extras };
  if (outcome === null) delete extras[planId];
  else extras[planId] = { areaId, outcome, ...mark };
  return touch({ ...draft, extras }, at);
}
export function addToCard(draft: VisitDraft, planId: string, at: string): VisitDraft {
  return draft.added.includes(planId) ? draft : touch({ ...draft, added: [...draft.added, planId] }, at);
}
export function draftPhotos(draft: VisitDraft): DraftPhoto[] {
  return [
    ...draft.photos,
    ...Object.values(draft.rooms).flatMap(r => r.photos ?? []),
    ...Object.values(draft.extras).flatMap(x => x.photos ?? []),
    ...draft.problems.flatMap(p => p.photos),
  ];
}
export function waitingPhotos(draft: VisitDraft): DraftPhoto[] {
  return draftPhotos(draft).filter(p => p.waiting || !p.photo);
}
/** Put uploaded photos in place of waiting ones (by draft photo id). */
export function withUploaded(draft: VisitDraft, uploaded: Map<string, TaskPhoto>): VisitDraft {
  const swap = (list: DraftPhoto[] | undefined) => list?.map(p => (uploaded.has(p.id) ? { id: p.id, photo: uploaded.get(p.id)! } : p));
  const rooms = Object.fromEntries(Object.entries(draft.rooms).map(([k, r]) => [k, { ...r, ...(r.photos ? { photos: swap(r.photos) } : {}) }]));
  const extras = Object.fromEntries(Object.entries(draft.extras).map(([k, x]) => [k, { ...x, ...(x.photos ? { photos: swap(x.photos) } : {}) }]));
  return {
    ...draft,
    rooms: rooms as VisitDraft["rooms"],
    extras: extras as VisitDraft["extras"],
    photos: swap(draft.photos)!,
    problems: draft.problems.map(p => ({ ...p, photos: swap(p.photos)! })),
  };
}

/** Is this draft's visit already saved (a resend after a save that went through)? */
export function visitSaved(workspace: Workspace, draft: Pick<VisitDraft, "placeId" | "visitId">): boolean {
  const site = findAsset(workspace, draft.placeId);
  return !!site?.logs.some(l => l.id === draft.visitId);
}

/** What Save visit will record, for the Finish summary. */
export interface VisitSummary {
  roomsDone: string[];
  roomsNot: { name: string; reason?: string }[];
  extras: { what: string; room: string; outcome: VisitExtraOutcome; reason?: string }[];
}
export function visitSummary(workspace: Workspace, draft: VisitDraft): VisitSummary {
  const record = recordFor(workspace, draft, "done");
  const areaName = new Map(areasOf(workspace, draft.placeId).map(a => [a.id, a.name]));
  return {
    roomsDone: record.rooms.filter(r => r.done).map(r => r.name),
    roomsNot: record.rooms.filter(r => !r.done).map(r => ({ name: r.name, ...(r.reason ? { reason: r.reason } : {}) })),
    extras: record.extras.map(x => ({ what: x.what, room: areaName.get(x.areaId) ?? "", outcome: x.outcome, ...(x.reason ? { reason: x.reason } : {}) })),
  };
}

function uploaded(list: DraftPhoto[] | undefined): TaskPhoto[] {
  return (list ?? []).flatMap(p => (p.photo ? [p.photo] : []));
}
function noteOf(mark: DraftMark): string {
  return [mark.reason, mark.note?.trim()].filter(Boolean).join(" · ");
}

function recordFor(workspace: Workspace, draft: VisitDraft, status: VisitStatus): VisitRecord {
  const rooms = areasOf(workspace, draft.placeId).filter(a => a.status === "active");
  if (status !== "done") return { status, startedAt: draft.startedAt, rooms: [], extras: [] };
  const plans = new Map<string, { area: Asset; planId: string }>();
  for (const area of areasOf(workspace, draft.placeId)) for (const p of area.plans) plans.set(p.id, { area, planId: p.id });
  const order = [...draft.chosen, ...draft.added, ...Object.keys(draft.extras), ...draft.didntFit].filter((id, i, all) => all.indexOf(id) === i);
  const extras: VisitRecord["extras"] = [];
  for (const planId of order) {
    const hit = plans.get(planId);
    if (!hit) continue;
    const plan = hit.area.plans.find(p => p.id === planId)!;
    const mark = draft.extras[planId];
    const onCard = draft.chosen.includes(planId) || draft.added.includes(planId);
    const outcome: VisitExtraOutcome = mark ? mark.outcome : onCard ? "not-done" : "didnt-fit";
    const every = jobEvery(plan);
    extras.push({
      planId,
      areaId: hit.area.id,
      what: plan.name,
      every: every ? `every ${everyText(every)}` : "",
      ...(plan.minutes ? { minutes: plan.minutes } : {}),
      outcome,
      ...(mark?.reason ? { reason: mark.reason } : {}),
    });
  }
  return {
    status,
    startedAt: draft.startedAt,
    rooms: rooms.map(a => {
      const r = draft.rooms[a.id];
      return { areaId: a.id, name: a.name, done: !!r?.done, ...(r && !r.done && r.reason ? { reason: r.reason } : {}) };
    }),
    extras,
    ...(draft.problems.length ? { problems: draft.problems.map(p => p.text.trim()).filter(Boolean) } : {}),
  };
}

/**
 * Save visit (the owner's tap): one visit entry on the place, one entry per
 * extra the owner marked (Done resets that job's clock; Checked and Not today
 * don't), and the visit task ticked (or skipped when the visit didn't
 * happen). The same draft saved twice changes nothing. Waiting photos must be
 * uploaded first: a draft with any is not saved.
 */
export function saveVisit(workspace: Workspace, draft: VisitDraft, status: VisitStatus, at: string): Workspace {
  const site = findAsset(workspace, draft.placeId);
  if (!site || site.type !== "place" || visitSaved(workspace, draft) || waitingPhotos(draft).length) return workspace;
  const record = recordFor(workspace, draft, status);
  const visitPhotos = [
    ...uploaded(draft.photos),
    ...(status === "done" ? Object.values(draft.rooms).flatMap(r => uploaded(r.photos)) : []),
    ...draft.problems.flatMap(p => uploaded(p.photos)),
  ];
  if (visitPhotos.length > MAX_LOG_PHOTOS) return workspace;
  let w = workspace;
  if (status === "done") {
    for (const [planId, mark] of Object.entries(draft.extras)) {
      const area = findAsset(w, mark.areaId);
      if (!area?.plans.some(p => p.id === planId)) continue;
      const photos = uploaded(mark.photos);
      w = addLogEntry(w, area.id, {
        id: `${draft.visitId}:${planId}`,
        kind: "service",
        date: draft.date,
        reading: null,
        cost: null,
        by: "",
        notes: noteOf(mark),
        conditionAfter: null,
        planId,
        taskId: null,
        createdAt: at,
        updatedAt: at,
        visitId: draft.visitId,
        ...(mark.outcome !== "done" ? { outcome: mark.outcome } : {}),
        ...(photos.length ? { photos: photos.slice(0, MAX_LOG_PHOTOS) } : {}),
      });
    }
  }
  const roomNotes = status === "done"
    ? Object.entries(draft.rooms)
        .filter(([, r]) => !r.done && r.note?.trim())
        .map(([areaId, r]) => `${areasOf(w, site.id).find(a => a.id === areaId)?.name ?? "Room"}: ${r.note!.trim()}`)
    : [];
  const before = w;
  w = addLogEntry(w, site.id, {
    id: draft.visitId,
    kind: "visit",
    date: draft.date,
    reading: null,
    cost: null,
    by: "",
    notes: [draft.note.trim(), ...roomNotes].filter(Boolean).join("\n").slice(0, 2000),
    conditionAfter: null,
    planId: null,
    taskId: null,
    createdAt: at,
    updatedAt: at,
    visitId: draft.visitId,
    visit: record,
    ...(visitPhotos.length ? { photos: visitPhotos } : {}),
  });
  if (w === before) return workspace;
  // The visit task for this day: ticked when it happened, skipped when it didn't.
  const task = visitTask(w, site);
  if (task && task.schedule.date === draft.date) {
    if (status === "done") w = { ...w, tasks: completeTask(w.tasks, task.id, at.slice(0, 10) === draft.date ? at : draft.date) };
    else {
      const skipped = skipOccurrence(task, draft.date);
      if (skipped) w = { ...w, tasks: w.tasks.map(t => (t.id === task.id ? skipped : t)) };
    }
  }
  return w;
}

export const VISIT_STATUS_TEXT: Record<VisitStatus, string> = {
  done: "Visit",
  "cancelled-client": "Cancelled by client",
  "couldnt-go": "I couldn't go",
  "no-access": "No access",
};

// ---------------------------------------------------------------------------
// Overview

export interface WorkDay {
  site: Asset;
  /** The visit day shown (today, or the next one within the week). */
  day: string | null;
  plan: VisitPlan | null;
  savedToday: number;
}
/** Each client place with its next visit within a week (or today's). */
export function workDays(workspace: Workspace, today: string): WorkDay[] {
  return workPlaces(workspace).map(site => {
    const { open, next } = visitDays(workspace, site, today);
    const day = open && open <= today ? today : next && daysBetween(today, next) <= 7 ? next : null;
    const savedToday = visitsAt(site).filter(v => v.entry.date === today).length;
    return { site, day, plan: day ? visitPlan(workspace, site, day) : null, savedToday };
  });
}

/** "4,100 of 5,000 history entries used", once it's 80% full. */
export function historyNote(workspace: Workspace): string | null {
  const { used, limit } = historyUse(workspace);
  if (used < limit * HISTORY_WARN_SHARE) return null;
  return `${used.toLocaleString("en-AU")} of ${limit.toLocaleString("en-AU")} history entries used. Old visits will need moving to their own store before it's full.`;
}

// ---------------------------------------------------------------------------
// Weekly reset: two different shortfalls (advisory)

export interface Shortfall {
  key: string;
  site: Asset;
  kind: "extras" | "contract";
  /** Visits that showed it, out of those looked at. */
  count: number;
  of: number;
  /** "extras": the usual shortfall in minutes (rounded up to 5). */
  shortMinutes: number;
  time: VisitTime;
  personName: string | null;
}

/**
 * Extras short (every room done, extras didn't fit at 3 of the last 4
 * visits): move some time to extras, showing what's left for regular
 * cleaning. Contract short (rooms left "Out of time" at 2 of the last 4, or
 * moving time would leave nothing for regular): the visit isn't long enough,
 * so talk to the client. Nothing changes without a tap.
 */
export function shortfalls(workspace: Workspace, today: string): Shortfall[] {
  const out: Shortfall[] = [];
  for (const site of workPlaces(workspace)) {
    const recent = visitsAt(site).filter(v => v.record.status === "done" && v.entry.date <= today).slice(0, SHORTFALL_VISITS);
    if (recent.length < 2) continue;
    if (site.visit?.leftOn && recent[0].entry.date <= site.visit.leftOn) continue;
    const time = visitTime(workspace, site);
    const person = personOf(workspace, site)?.name ?? null;
    const roomsShort = recent.filter(v => v.record.rooms.some(r => !r.done && r.reason === OUT_OF_TIME)).length;
    const extrasShort = recent.filter(v => v.record.rooms.every(r => r.done) && v.record.extras.some(x => x.outcome === "didnt-fit"));
    const base = { site, of: recent.length, time, personName: person };
    if (roomsShort >= 2) {
      out.push({ ...base, key: `short:contract:${site.id}`, kind: "contract", count: roomsShort, shortMinutes: 0 });
      continue;
    }
    if (extrasShort.length >= 3) {
      const avg = extrasShort.reduce((n, v) => n + v.record.extras.filter(x => x.outcome === "didnt-fit").reduce((m, x) => m + (x.minutes ?? DEFAULT_JOB_MINUTES), 0), 0) / extrasShort.length;
      const shortMinutes = Math.max(5, Math.ceil(avg / 5) * 5);
      const tooMuch = time.minutes !== null && time.extraMinutes + shortMinutes >= time.minutes;
      out.push({ ...base, key: `short:${tooMuch ? "contract" : "extras"}:${site.id}`, kind: tooMuch ? "contract" : "extras", count: extrasShort.length, shortMinutes });
    }
  }
  return out;
}

/** Move minutes from regular cleaning to extras (the owner's tap). */
export function moveToExtras(workspace: Workspace, siteId: string, minutes: number, today: string, at: string): Workspace {
  const site = findAsset(workspace, siteId);
  if (!site) return workspace;
  const time = visitTime(workspace, site);
  return editWorkFields(workspace, siteId, { visit: { ...(site.visit?.minutes !== undefined ? { minutes: site.visit.minutes } : {}), extraMinutes: time.extraMinutes + minutes, leftOn: today } }, at);
}
/** Leave it: quiet until a newer visit shows it again. */
export function leaveShortfall(workspace: Workspace, siteId: string, today: string, at: string): Workspace {
  const site = findAsset(workspace, siteId);
  if (!site) return workspace;
  return editWorkFields(workspace, siteId, { visit: { ...(site.visit ?? { extraMinutes: visitTime(workspace, site).extraMinutes }), leftOn: today } }, at);
}
/** Follow up with the client: a People & Follow-ups contact date today. Nothing is sent. */
export function followUpClient(workspace: Workspace, siteId: string, today: string, at: string): Workspace {
  const site = findAsset(workspace, siteId);
  if (!site?.personId) return workspace;
  return leaveShortfall(checkBack(workspace, site.personId, today, at), siteId, today, at);
}

// ---------------------------------------------------------------------------
// Setting up a new client place

export interface RoomSpec {
  name: string;
  spec: string;
  jobs: { name: string; every: JobEvery; minutes?: number; offered?: boolean }[];
}

const m4 = { n: 4, unit: "weeks" } as const;
const m3 = { n: 3, unit: "months" } as const;
const y1 = { n: 12, unit: "months" } as const;
/** Six starter rooms (copied in; changing a client's copy never touches another). */
export const STARTER_ROOMS: readonly RoomSpec[] = [
  { name: "Kitchen", spec: "Benches, sink, appliance fronts, floor", jobs: [{ name: "Cupboard fronts", every: m4, minutes: 10 }, { name: "Fridge inside", every: m3, minutes: 20 }, { name: "Cupboard insides", every: y1, minutes: 45 }] },
  { name: "Bathroom", spec: "Shower, toilet, basin, mirror, floor", jobs: [{ name: "Grout detail", every: m4, minutes: 10 }, { name: "Deep descale", every: m3, minutes: 20 }, { name: "Full detail", every: y1, minutes: 45 }] },
  { name: "Bedroom", spec: "Dusting, vacuuming, make the bed", jobs: [{ name: "Skirting boards", every: m4, minutes: 10 }, { name: "Under furniture", every: m3, minutes: 15 }, { name: "Wardrobe insides", every: y1, minutes: 30 }] },
  { name: "Lounge", spec: "Surfaces, dusting, vacuuming", jobs: [{ name: "Upholstery vacuum", every: m4, minutes: 10 }, { name: "Behind furniture", every: m3, minutes: 20 }, { name: "Deep upholstery clean", every: y1, minutes: 60 }] },
  { name: "Laundry", spec: "Sink, surfaces, floor", jobs: [{ name: "Appliance detail", every: m4, minutes: 10 }, { name: "Behind appliances", every: m3, minutes: 20 }, { name: "Full detail", every: y1, minutes: 30 }] },
  { name: "Hallway", spec: "Surfaces, floor", jobs: [{ name: "Doors and switches", every: m4, minutes: 5 }, { name: "High dusting", every: m3, minutes: 15 }, { name: "Wall wash", every: y1, minutes: 45 }] },
];

/** Another place's rooms as a pattern: names, specs, jobs and intervals only (no history, dates or photos). */
export function roomsOf(workspace: Workspace, siteId: string): RoomSpec[] {
  return areasOf(workspace, siteId)
    .filter(a => a.status === "active")
    .map(a => ({
      name: a.name,
      spec: a.spec ?? "",
      jobs: a.plans.flatMap(p => {
        const every = jobEvery(p);
        return every ? [{ name: p.name, every, ...(p.minutes ? { minutes: p.minutes } : {}), ...(p.offered ? { offered: true } : {}) }] : [];
      }),
    }));
}

/** Add rooms and their jobs to a place. Every job starts "not done here yet". */
export function addRooms(workspace: Workspace, siteId: string, rooms: readonly RoomSpec[], at: string, newId: (kind: "area" | "plan") => string): Workspace {
  const site = findAsset(workspace, siteId);
  if (!site || site.type !== "place") return workspace;
  let w = workspace;
  for (const room of rooms) {
    const areaId = newId("area");
    const added = addAsset(w, newAsset(areaId, room.name, "area", at, { placeId: siteId, meter: null, ...(room.spec.trim() ? { spec: room.spec.trim() } : {}) }));
    if (added === w) continue;
    w = added;
    for (const job of room.jobs) {
      w = addPlan(w, areaId, {
        id: newId("plan"),
        name: job.name,
        everyMonths: null,
        everyMeter: null,
        startDate: null,
        startReading: null,
        listTemplateId: null,
        taskId: null,
        createdAt: at,
        updatedAt: at,
        every: job.every,
        ...(job.minutes ? { minutes: job.minutes } : {}),
        ...(job.offered ? { offered: true as const } : {}),
      });
    }
  }
  return w;
}

export interface SpreadItem {
  areaId: string;
  planId: string;
  name: string;
  visit: string;
  /** The counting date that makes it due on that visit (never a Done). */
  start: string;
}

/**
 * Spread first dates: jobs with no history and no date are given a counting
 * date so each falls due on one of the coming visits, filling each visit's
 * extra time, shorter intervals first. Only start dates are suggested.
 */
export function spreadFirstDates(workspace: Workspace, site: Asset, today: string, visits = 8): SpreadItem[] {
  const days = upcomingVisitDays(workspace, site, today, visits);
  if (!days.length) return [];
  const budget = visitTime(workspace, site).extraMinutes;
  const room = new Map(days.map(d => [d, budget]));
  const todo: { area: Asset; plan: Asset["plans"][number]; every: JobEvery; minutes: number }[] = [];
  for (const area of areasOf(workspace, site.id).filter(a => a.status === "active")) {
    for (const plan of area.plans) {
      const every = jobEvery(plan);
      if (!every || plan.offered || plan.pausedOn || plan.startDate || plan.countsFrom === "set-dates" || planEntries(area, plan.id).length) continue;
      todo.push({ area, plan, every, minutes: plan.minutes ?? DEFAULT_JOB_MINUTES });
    }
  }
  const length = (e: JobEvery) => e.n * (e.unit === "months" ? 30 : e.unit === "weeks" ? 7 : 1);
  todo.sort((a, b) => length(a.every) - length(b.every) || b.minutes - a.minutes);
  const out: SpreadItem[] = [];
  for (const t of todo) {
    // Within one interval of today, the first visit it fits; else the roomiest.
    const limit = addEvery(today, t.every);
    const options = days.filter(d => d < limit || d === days[0]);
    const fit = options.find(d => room.get(d)! >= t.minutes) ?? [...options].sort((a, b) => room.get(b)! - room.get(a)!)[0];
    room.set(fit, room.get(fit)! - t.minutes);
    out.push({ areaId: t.area.id, planId: t.plan.id, name: t.plan.name, visit: fit, start: addEvery(fit, t.every, -1) });
  }
  return out;
}

/** Apply the spread (the owner's tap): start dates only. */
export function applySpread(workspace: Workspace, items: SpreadItem[], at: string): Workspace {
  return items.reduce((w, item) => editPlan(w, item.areaId, item.planId, { startDate: item.start }, at), workspace);
}
