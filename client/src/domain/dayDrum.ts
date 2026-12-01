/**
 * The day drum on Today (Your day): the same picture as the home screen widget (one
 * widgetSnapshot, built by the same rules as Today), laid out as one column
 * the owner rolls with a finger. Read only.
 *
 * Order: today's finished jobs (ticked), then Now, then the rest of today,
 * then each of the next days under a day heading. The drum rests on Now.
 */
import { clockAmPm, minutesToTime } from "./time";
import type { WidgetChip, WidgetCushion, WidgetFrame, WidgetSnapshot } from "./widget";

export interface DrumEntry {
  key: string;
  kind: "heading" | "item" | "now";
  /** 0 = today, 1 = tomorrow, … */
  day: number;
  time: string;
  title: string;
  /** Detail under the centre row. */
  meta: string;
  /** "leave in 25m", or "". */
  leave: string;
  /** Red only when there's no cushion left. */
  leaveRed: boolean;
  /** Done jobs fade; a slip never does. */
  faded: boolean;
  ticked: boolean;
  chip: WidgetChip | null;
  taskId: string | null;
  /** The block to outline on the day line, or null. */
  start: number | null;
  end: number | null;
}

const clock = (m: number) => clockAmPm(minutesToTime(m));

export function drumLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function frameAt(snap: WidgetSnapshot, minute: number): WidgetFrame | null {
  let pick: WidgetFrame | null = snap.frames[0] ?? null;
  for (const f of snap.frames) if (f.at <= minute) pick = f;
  return pick;
}

/** The cushion line, counted from the clock. Never confident when the finish is unknown. */
export function cushionText(c: WidgetCushion | null, minute: number): string {
  if (!c) return "";
  if (c.kind === "unknown") return c.text;
  const from = c.from === null ? minute : Math.max(minute, c.from);
  const left = c.to - from;
  const word = c.kind === "cushion" ? "Cushion" : "Free";
  if (left > 0) return `${word} ${drumLength(left)}`;
  const none = c.kind === "cushion" ? "No cushion left" : "No free time left";
  return left < 0 ? `${none} · over by ${drumLength(-left)}` : none;
}

const blank = (over: Partial<DrumEntry> & Pick<DrumEntry, "key" | "kind" | "day">): DrumEntry => ({
  time: "",
  title: "",
  meta: "",
  leave: "",
  leaveRed: false,
  faded: false,
  ticked: false,
  chip: null,
  taskId: null,
  start: null,
  end: null,
  ...over,
});

export function drumEntries(snap: WidgetSnapshot, minute: number): DrumEntry[] {
  const frame = frameAt(snap, minute);
  const on = frame?.on ?? null;
  const onId = on?.taskId ?? null;
  const nothingOn = !onId;
  const c = frame?.cushion ?? null;
  // With nothing on, the time until you leave (or start) is simply free.
  const cushion = cushionText(c && nothingOn && c.kind === "cushion" ? { ...c, kind: "free" } : c, minute);
  // With nothing on, Now says how much free time there is.
  const now = blank({
    key: "now",
    kind: "now",
    day: 0,
    time: "Now",
    title: nothingOn ? cushion || "Free" : on?.text ?? "",
    meta: nothingOn ? "" : cushion,
    chip: on?.chip ?? null,
    taskId: onId,
  });
  const today = snap.days[0]?.items ?? [];
  const past: DrumEntry[] = [];
  const ahead: DrumEntry[] = [];
  for (const it of today) {
    if (!it.done && onId && it.taskId === onId) {
      now.start = it.start;
      now.end = Math.max(it.end, it.likelyEnd);
      continue; // the Now row speaks for it
    }
    const base = { day: 0, taskId: it.taskId, start: it.start, end: it.end, time: clock(it.start) };
    if (it.done || it.start <= minute) {
      past.push(
        blank({
          ...base,
          key: `t-${it.taskId}-${it.start}`,
          kind: "item",
          title: it.title,
          ticked: it.done,
          faded: it.done,
          meta: it.done ? "done" : it.end <= minute ? "slipped · not marked" : `till ${clock(it.end)}`,
        })
      );
      continue;
    }
    let leave = "";
    let leaveRed = false;
    if (it.leaveBy !== null) {
      const leaveIn = it.leaveBy - minute;
      let ready = minute;
      for (const p of today) if (!p.done && p.start < it.start) ready = Math.max(ready, p.likelyEnd);
      leave = leaveIn > 0 ? `leave in ${drumLength(leaveIn)}` : "time to leave";
      leaveRed = it.leaveBy - ready <= 0;
    }
    ahead.push(
      blank({
        ...base,
        key: `t-${it.taskId}-${it.start}`,
        kind: "item",
        title: it.title,
        meta: [`till ${clock(it.end)}`, it.place].filter(Boolean).join(" · "),
        leave,
        leaveRed,
        chip: it.chips[0] ?? null,
      })
    );
  }
  const out = [...past, now, ...ahead];
  snap.days.slice(1).forEach((d, i) => {
    const day = i + 1;
    out.push(blank({ key: `h-${d.date}`, kind: "heading", day, title: d.label }));
    if (!d.items.length) out.push(blank({ key: `n-${d.date}`, kind: "item", day, title: "Nothing booked", faded: true }));
    for (const it of d.items) {
      out.push(
        blank({
          key: `d-${d.date}-${it.taskId}-${it.start}`,
          kind: "item",
          day,
          time: clock(it.start),
          title: it.title,
          meta: it.place ?? "",
          taskId: it.taskId,
          start: it.start,
          end: it.end,
        })
      );
    }
  });
  return out;
}

export function nowIndex(entries: DrumEntry[]): number {
  const i = entries.findIndex(e => e.kind === "now");
  return i < 0 ? 0 : i;
}
