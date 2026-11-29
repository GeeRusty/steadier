/**
 * Home screen widget: a read-only picture of today, built from the same
 * todayPlan() the Today page uses, so the two can never disagree.
 *
 * The phone fetches a snapshot every ~15 minutes and redraws it offline, so a
 * snapshot carries "frames": what the lines say from each change point over
 * the next few hours. Counting (cushion minutes) is left to the phone, which
 * only subtracts the clock from a fixed minute.
 *
 * Scheduled now and confirmed now are different. Only the focus timer on a
 * task counts as "on it". A booking that has started without that is
 * "Scheduled now · not started", and an unmarked slip is named, never skipped.
 */
import type { Task, Workspace } from "./types";
import { clockAmPm, minutesToTime } from "./time";
import { todayPlan, type TodayRow } from "./todayPlan";
import { placesOf } from "./places";

export const WIDGET_SNAPSHOT_VERSION = 1;
/** How far ahead frames are worked out. Past this the phone needs a fetch. */
export const WIDGET_FRAME_HORIZON_MINUTES = 4 * 60;

export interface WidgetChip {
  text: string;
  /** Red only for a clash. */
  red: boolean;
}

export interface WidgetLine {
  text: string;
  chip: WidgetChip | null;
}

/**
 * Cushion is counted on the phone: minutes = to - max(from ?? now, now).
 * "cushion" when travel allowances are counted, "free" when the next place has
 * none, "unknown" when the finish isn't known (the phone shows text only).
 */
export interface WidgetCushion {
  kind: "cushion" | "free" | "unknown";
  /** Fixed start of the count (a likely finish), or null to count from now. */
  from: number | null;
  to: number;
  /** Shown for "unknown". */
  text: string;
}

export interface WidgetFrame {
  /** Minute after midnight this frame starts to apply. */
  at: number;
  on: WidgetLine;
  next: WidgetLine | null;
  cushion: WidgetCushion | null;
}

export interface WidgetBlock {
  start: number;
  end: number;
  done: boolean;
  slipped: boolean;
  clash: boolean;
}

/** One booking still ahead today, for the rest-of-day list. */
export interface WidgetItem {
  start: number;
  /** Planned end. */
  end: number;
  /** Honest likely end (at least the planned end). */
  likelyEnd: number;
  title: string;
  /** "at Bunnings", or null. */
  place: string | null;
  /** The next small step, or "". */
  detail: string;
  leaveBy: number | null;
  /** Off-normal chips only, at most two, as on Today. */
  chips: WidgetChip[];
}

export interface WidgetSnapshot {
  version: typeof WIDGET_SNAPSHOT_VERSION;
  day: string;
  /** ISO time the server built this. */
  generatedAt: string;
  /** Strip range in minutes after midnight. */
  stripFrom: number;
  stripTo: number;
  blocks: WidgetBlock[];
  frames: WidgetFrame[];
  /**
   * Every booking not done and not yet started, to the end of the day. The
   * phone drops each one as its start passes and counts the gaps between.
   */
  rest: WidgetItem[];
}

const clock = (minute: number) => clockAmPm(minutesToTime(minute));

/** Likely finish of what's confirmed on, or null when it isn't known. */
function likelyFinish(row: TodayRow, workspace: Workspace, minute: number, nowMs: number): number | null {
  const focus = workspace.focus;
  if (row.start !== null && row.end !== null) return Math.max(row.end, row.likelyEnd ?? row.end);
  if (focus?.running && focus.taskId === row.task.id && focus.remaining > 0) {
    const elapsed = Math.max(0, Math.floor((nowMs - focus.updatedAt) / 1000));
    const left = Math.max(0, focus.remaining - elapsed);
    return left > 0 ? minute + Math.ceil(left / 60) : null;
  }
  return null;
}

/** The lines at one minute. */
export function widgetFrame(
  workspace: Workspace,
  tasks: Task[],
  day: string,
  minute: number,
  nowMs: number
): WidgetFrame {
  const plan = todayPlan(workspace, tasks, day, minute);
  const confirmed = plan.now.find(r => r.mode === "focus" || r.focusRunning !== undefined) ?? null;
  const scheduled = plan.now.find(r => r.mode === "block" && r.task.id !== confirmed?.task.id) ?? null;
  const slipped = plan.slipped[0] ?? null;

  let on: WidgetLine;
  let finish: number | null = null;
  let finishKnown = false;
  if (confirmed) {
    finish = likelyFinish(confirmed, workspace, minute, nowMs);
    finishKnown = finish !== null;
    const paused = workspace.focus && !workspace.focus.running;
    on = {
      text: `On: ${confirmed.task.title}${finish !== null ? ` · likely ${clock(finish)}` : " · finish not known"}`,
      chip: paused ? { text: "paused", red: false } : null,
    };
  } else if (slipped) {
    on = {
      text: `${slipped.task.title}${slipped.end !== null ? `, due to finish ${clock(slipped.end)}` : ""}`,
      chip: { text: "slipped · not marked", red: false },
    };
  } else if (scheduled) {
    on = { text: `Scheduled now: ${scheduled.task.title}`, chip: { text: "not started", red: false } };
  } else {
    on = { text: "Nothing on now", chip: null };
    finish = minute;
    finishKnown = true;
  }

  const upcoming = plan.agenda.find(
    (e): e is Extract<typeof e, { kind: "item" }> =>
      e.kind === "item" && e.fixed && !e.done && e.row.start !== null && e.row.start > minute
  );
  let next: WidgetLine | null = null;
  let cushion: WidgetCushion | null = null;
  if (upcoming) {
    const row = upcoming.row;
    const clash = !!confirmed?.chips.some(c => c.kind === "clash");
    next = {
      text: `Next: ${row.task.title} ${clock(row.start!)}${row.leaveBy !== null ? ` · leave by ${clock(row.leaveBy)}` : ""}`,
      chip: clash ? { text: "clash", red: true } : null,
    };
    const to = row.leaveBy ?? row.start!;
    if (!finishKnown) {
      cushion = {
        kind: "unknown",
        from: null,
        to,
        text: confirmed ? "Finish not known · no cushion shown" : "Not started · no cushion shown",
      };
    } else {
      cushion = {
        kind: row.leaveBy !== null ? "cushion" : "free",
        from: finish !== null && finish > minute ? finish : null,
        to,
        text: "",
      };
    }
  } else {
    next = { text: "Nothing else booked today", chip: null };
  }
  return { at: minute, on, next, cushion };
}

/** Minutes where the lines can change: starts, ends, likely finishes, leave-bys. */
function changePoints(workspace: Workspace, tasks: Task[], day: string, minute: number): number[] {
  const plan = todayPlan(workspace, tasks, day, minute);
  const points = new Set<number>();
  for (const entry of plan.agenda) {
    if (entry.kind !== "item") continue;
    const r = entry.row;
    for (const m of [r.start, r.end, r.likelyEnd, r.leaveBy]) if (m !== null && m > minute) points.add(m);
  }
  const focus = workspace.focus;
  if (focus?.running && focus.remaining > 0) points.add(minute + Math.ceil(focus.remaining / 60));
  return [...points].filter(m => m > minute && m < 24 * 60).sort((a, b) => a - b);
}

/** The whole snapshot for the phone. Read only. */
export function widgetSnapshot(
  workspace: Workspace,
  tasks: Task[],
  day: string,
  minute: number,
  now: Date = new Date()
): WidgetSnapshot {
  const nowMs = now.getTime();
  const plan = todayPlan(workspace, tasks, day, minute);
  const blocks: WidgetBlock[] = plan.agenda.flatMap(entry =>
    entry.kind === "item" && entry.fixed && entry.row.start !== null
      ? [
          {
            start: entry.row.start,
            end: entry.done ? entry.row.end ?? entry.row.start + entry.minutes : Math.max(entry.row.end ?? 0, entry.row.likelyEnd ?? 0, entry.row.start + entry.minutes),
            done: entry.done,
            slipped: entry.slipped,
            clash: entry.row.chips.some(c => c.kind === "clash"),
          },
        ]
      : []
  );
  const places = placesOf(workspace);
  const rest: WidgetItem[] = plan.agenda.flatMap(entry => {
    if (entry.kind !== "item" || !entry.fixed || entry.done || entry.row.start === null || entry.row.start <= minute) return [];
    const r = entry.row;
    const end = r.end ?? r.start! + entry.minutes;
    const place = r.task.placeId ? places.find(p => p.id === r.task.placeId) : undefined;
    return [
      {
        start: r.start!,
        end,
        likelyEnd: Math.max(end, r.likelyEnd ?? end),
        title: r.task.title,
        place: place ? `at ${place.name}` : null,
        detail: (r.task.nextAction ?? "").trim(),
        leaveBy: r.leaveBy,
        chips: r.chips.slice(0, 2).map(c => ({ text: c.text, red: c.red })),
      },
    ];
  });
  const frames: WidgetFrame[] = [widgetFrame(workspace, tasks, day, minute, nowMs)];
  const horizon = minute + WIDGET_FRAME_HORIZON_MINUTES;
  for (const at of changePoints(workspace, tasks, day, minute)) {
    if (at > horizon) break;
    // The minute a change point is reached, as if the clock had moved on.
    frames.push(widgetFrame(workspace, tasks, day, at, nowMs + (at - minute) * 60_000));
    if (frames.length >= 40) break;
  }
  const first = blocks.length ? Math.min(...blocks.map(b => b.start)) : minute;
  const last = blocks.length ? Math.max(...blocks.map(b => b.end)) : minute;
  const stripFrom = Math.max(0, Math.min(7 * 60, Math.floor(Math.min(first, minute) / 60) * 60));
  const stripTo = Math.min(24 * 60, Math.max(21 * 60, Math.ceil(Math.max(last, minute) / 60) * 60));
  return {
    version: WIDGET_SNAPSHOT_VERSION,
    day,
    generatedAt: now.toISOString(),
    stripFrom,
    stripTo,
    blocks,
    frames,
    rest,
  };
}
