import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Task, Workspace } from "../../domain/types";
import { adelaideTimestamp } from "../../../../shared/time";
import { adelaideClock, formatCompactDuration, formatTime, minutesToTime, shiftDays, timeToMinutes, weekdayOf } from "../../domain/time";
import {
  addBlock,
  addNote,
  BLOCK_COLOURS,
  BLOCK_ICONS,
  BLOCK_NOTE_LIMIT,
  BLOCK_REWARD_LIMIT,
  BLOCK_STEP_LIMIT,
  blocksOf,
  bookedOutlines,
  clashText,
  clearNote,
  currentBlock,
  dayBlocks,
  deleteBlock,
  doneMinutes,
  doneText,
  endNow,
  markDone,
  extendToday,
  lastNote,
  nextBlock,
  notesFor,
  overlapWarning,
  phaseOf,
  phoneStatusLine,
  recentNames,
  skipToday,
  slideRest,
  tickStep,
  timeLeftText,
  updateBlock,
  type BlockColour,
  type BlockCueSettings,
  type BlockStrength,
  type DayBlock,
  type SlideBy,
  type TimeBlock,
} from "../../domain/blocks";
import { dayList, spanText, type DayTask } from "../../domain/dayList";

interface Props {
  workspace: Workspace;
  tasks: Task[];
  readOnly: boolean;
  onMutate: (update: (w: Workspace) => Workspace) => boolean;
  readRef?: React.MutableRefObject<(() => string) | null>;
}

const PX_PER_MIN = 1.1;
const WEEKDAYS = [
  { d: 1, label: "M" },
  { d: 2, label: "T" },
  { d: 3, label: "W" },
  { d: 4, label: "T" },
  { d: 5, label: "F" },
  { d: 6, label: "S" },
  { d: 0, label: "S" },
];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A short, warm two-note chime for Done. Quiet, and only when you tap it. */
export function playDoneChime(): void {
  try {
    const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    [523.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.16;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.95);
    });
    window.setTimeout(() => void ctx.close(), 1500);
  } catch {
    // No sound: the card still says it.
  }
}

function newId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

/** "9am–12pm · 3h" */
export function rangeText(start: number, end: number): string {
  const len = end - start;
  const h = Math.floor(len / 60);
  const m = len % 60;
  const length = h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
  return `${formatTime(minutesToTime(start)).replace(" ", "")}–${formatTime(minutesToTime(end % (24 * 60))).replace(" ", "")} · ${length}`;
}

function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === shiftDays(today, 1)) return "Tomorrow";
  if (day === shiftDays(today, -1)) return "Yesterday";
  const [, m, d] = day.split("-").map(Number);
  return `${DAY_NAMES[weekdayOf(day)]} ${d} ${MONTHS[m - 1]}`;
}

function repeatText(block: TimeBlock): string {
  if (!block.repeat.length) return "One day";
  const r = block.repeat;
  if (r.length === 7) return "Every day";
  if (r.length === 5 && [1, 2, 3, 4, 5].every(d => r.includes(d))) return "Weekdays";
  if (r.length === 2 && r.includes(0) && r.includes(6)) return "Weekends";
  return WEEKDAYS.filter(w => r.includes(w.d)).map(w => DAY_NAMES[w.d]).join(" ");
}

/** Lanes for overlapping blocks (allowed; shown side by side). */
function lanes(list: DayBlock[]): Map<string, { lane: number; of: number }> {
  const out = new Map<string, { lane: number; of: number }>();
  let group: DayBlock[] = [];
  let groupEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    const assigned: [DayBlock, number][] = [];
    for (const b of group) {
      let lane = ends.findIndex(e => e <= b.start);
      if (lane < 0) {
        lane = ends.length;
        ends.push(b.end);
      } else ends[lane] = b.end;
      assigned.push([b, lane]);
    }
    for (const [b, lane] of assigned) out.set(b.block.id, { lane, of: ends.length });
    group = [];
  };
  for (const b of list) {
    if (group.length && b.start >= groupEnd) flush();
    group.push(b);
    groupEnd = Math.max(groupEnd, b.end);
  }
  if (group.length) flush();
  return out;
}

/** After a change, the Android app picks the cues up at once (on the phone itself). */
export function nudgePhone(workspace: Workspace) {
  if (typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) return;
  if (!blocksOf(workspace).phone) return;
  try {
    window.location.href = "intent://blocks?sync=1#Intent;scheme=steadier-widget;package=com.geerusty.steadier;end";
  } catch {
    // The phone checks again within 15 minutes anyway.
  }
}

type Sheet = { mode: "new"; start: number; minutes: number; name?: string } | { mode: "edit"; blockId: string } | null;
type PendingTime = { blockId: string; start: number; minutes: number } | null;

export default function BlocksView({ workspace, tasks, readOnly, onMutate, readRef }: Props) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const clock = adelaideClock(new Date(nowMs));
  const today = clock.date;
  const minute = clock.minutes;
  const [day, setDay] = useState(today);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [pendingTime, setPendingTime] = useState<PendingTime>(null);
  const [slideOpen, setSlideOpen] = useState(false);
  const [undo, setUndo] = useState<{ text: string; before: Workspace["blocks"] } | null>(null);
  const [doneCard, setDoneCard] = useState<{ blockId: string; name: string; minutes: number; reward?: string } | null>(null);
  const store = blocksOf(workspace);
  const list = useMemo(() => dayBlocks(store, day), [store, day]);
  const booked = useMemo(() => bookedOutlines(workspace, day, tasks), [workspace, day, tasks]);
  const isToday = day === today;
  const current = isToday ? currentBlock(list, minute) : null;
  const upNext = isToday ? nextBlock(list, minute) : null;
  const planned = useMemo(() => dayList(workspace, tasks, day, today, minute), [workspace, tasks, day, today, minute]);
  const freeOf = new Map([planned.current, ...planned.past, ...planned.ahead].flatMap(e => (e?.kind === "block" ? [[e.block.block.id, e.free] as const] : [])));
  const status = phoneStatusLine(store, new Date(nowMs));

  const change = (update: (w: Workspace) => Workspace): boolean => {
    if (readOnly) return false;
    let next: Workspace | null = null;
    const ok = onMutate(w => {
      next = update(w);
      return next;
    });
    if (ok && next) nudgePhone(next);
    return ok;
  };
  const withUndo = (text: string, update: (w: Workspace) => Workspace) => {
    const before = workspace.blocks;
    if (change(update)) setUndo({ text, before });
  };

  useEffect(() => {
    if (!readRef) return;
    readRef.current = () => {
      if (!list.length) return `${dayLabel(day, today)}: no blocks.`;
      const parts = list.map(b => `${b.block.name}, ${formatTime(minutesToTime(b.start))} to ${formatTime(minutesToTime(b.end % 1440))}`);
      const now = current ? ` Now: ${current.block.name}, ${timeLeftText(current.end - minute)}.` : "";
      return `${dayLabel(day, today)}.${now} ${parts.join(". ")}.`;
    };
    return () => {
      readRef.current = null;
    };
  }, [readRef, list, day, today, current, minute]);

  // Timeline range: 6am–10pm, widened to fit the day's blocks and bookings.
  const first = Math.min(6 * 60, ...list.map(b => b.start), ...booked.map(b => b.start));
  const last = Math.max(22 * 60, ...list.map(b => b.end), ...booked.map(b => b.end));
  const from = Math.floor(first / 60) * 60;
  const to = Math.min(24 * 60 + 6 * 60, Math.ceil(last / 60) * 60);
  const laneMap = lanes(list);

  function openGap(atMinute: number) {
    if (readOnly) return;
    const start = Math.max(0, Math.floor(atMinute / 15) * 15);
    const after = list.find(b => b.start > start);
    const minutes = Math.max(15, Math.min(60, (after?.start ?? start + 60) - start));
    setSheet({ mode: "new", start, minutes });
  }

  function applyTime(blockId: string, start: number, minutes: number, scope: "today" | "every") {
    change(w => updateBlock(w, blockId, { start: minutesToTime(Math.max(0, Math.min(1439, start))), minutes }, scope, day, adelaideTimestamp()));
    setPendingTime(null);
  }

  function proposeTime(block: TimeBlock, start: number, minutes: number) {
    if (block.repeat.length) setPendingTime({ blockId: block.id, start, minutes });
    else applyTime(block.id, start, minutes, "every");
  }

  function done(b: DayBlock) {
    const minutes = doneMinutes(b, minute);
    withUndo(`Marked ${b.block.name} done.`, w => markDone(w, b.block.id, today, minute, adelaideTimestamp()));
    if (readOnly) return;
    playDoneChime();
    setDoneCard({ blockId: b.block.id, name: b.block.name, minutes, reward: b.block.reward });
  }

  function slide(by: SlideBy) {
    const before = workspace.blocks;
    let text = "";
    const ok = change(w => {
      const out = slideRest(w, day, minute, by, tasks);
      text = out.moved.length
        ? `${by === "now" ? "Started the rest from now" : `Slid the rest ${by} min`}.${clashText(out.clashes) ? ` ${clashText(out.clashes)}` : ""}`
        : "Nothing left to slide today.";
      return out.workspace;
    });
    setSlideOpen(false);
    if (ok) setUndo({ text, before });
  }

  return (
    <section className="bk-page" aria-label="Blocks">
      <p className={status.on ? "bk-status" : "bk-status bk-status-off"} role="status">
        {status.text}
      </p>

      {isToday && current && (
        <NowCard
          b={current}
          free={planned.current?.free ?? 0}
          onOpen={() => setSheet({ mode: "edit", blockId: current.block.id })}
          minute={minute}
          note={lastNote(store, current.block.id)?.text ?? null}
          readOnly={readOnly}
          onTick={i => change(w => tickStep(w, current.block.id, today, i))}
          onDone={() => done(current)}
          onMore={() => withUndo(`${current.block.name} runs 10 more minutes.`, w => extendToday(w, current.block.id, today, 10))}
          onStop={() => {
            withUndo(`${current.block.name} stopped at ${formatTime(minutesToTime(minute))}.`, w => endNow(w, current.block.id, today, minute));
            setSheet({ mode: "edit", blockId: current.block.id });
          }}
        >
          {planned.current && planned.current.tasks.length > 0 && (
            <ul className="bk-card-tasks">
              {planned.current.tasks.map(t => (
                <li key={t.taskId} className="bk-card-task">
                  <span className="bk-card-task-main">
                    <span className="bk-card-title">{t.title}</span>
                    <span>{taskWhen(t)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </NowCard>
      )}
      {doneCard && (
        <DoneCard
          {...doneCard}
          onClose={() => setDoneCard(null)}
          onNote={() => {
            setSheet({ mode: "edit", blockId: doneCard.blockId });
            setDoneCard(null);
          }}
        />
      )}
      {isToday && !current && upNext && (
        <p className="bk-next">
          Next · <strong>{upNext.block.name}</strong> at {formatTime(minutesToTime(upNext.start))}
          {lastNote(store, upNext.block.id) ? <span className="bk-muted"> · Last time: {lastNote(store, upNext.block.id)!.text}</span> : null}
        </p>
      )}

      <div className="bk-daybar">
        <button type="button" className="tp-btn bk-arrow" aria-label="Day before" onClick={() => setDay(shiftDays(day, -1))}>
          ‹
        </button>
        <button type="button" className="bk-daylabel" onClick={() => setDay(today)} aria-label="Back to today">
          {dayLabel(day, today)}
        </button>
        <button type="button" className="tp-btn bk-arrow" aria-label="Day after" onClick={() => setDay(shiftDays(day, 1))}>
          ›
        </button>
        <span className="bk-spacer" />
        {isToday && !readOnly && list.some(b => b.start > minute) && (
          <button type="button" className="tp-btn" aria-expanded={slideOpen} onClick={() => setSlideOpen(o => !o)}>
            Slide the rest
          </button>
        )}
        {!readOnly && (
          <button type="button" className="tp-btn bk-add" onClick={() => openGap(isToday ? Math.max(minute, 6 * 60) : 9 * 60)}>
            + Block
          </button>
        )}
      </div>

      {slideOpen && (
        <div className="bk-slide" role="group" aria-label="Slide the rest">
          {([10, 15, 30] as const).map(by => (
            <button key={by} type="button" className="tp-btn" onClick={() => slide(by)}>
              {by} min
            </button>
          ))}
          <button type="button" className="tp-btn" onClick={() => slide("now")}>
            Start from now
          </button>
        </div>
      )}
      {undo && (
        <p className="bk-undo" role="status">
          <span>{undo.text}</span>
          <button
            type="button"
            className="tp-btn"
            onClick={() => {
              const before = undo.before;
              change(w => {
                const next = { ...w };
                if (before) next.blocks = before;
                else delete next.blocks;
                return next;
              });
              setUndo(null);
            }}
          >
            Undo
          </button>
          <button type="button" className="bk-x" aria-label="Dismiss" onClick={() => setUndo(null)}>
            ×
          </button>
        </p>
      )}

      {pendingTime && (
        <div className="bk-scope" role="group" aria-label="Change just today or every time">
          <span>Change it just today, or every time?</span>
          <button type="button" className="tp-btn" onClick={() => applyTime(pendingTime.blockId, pendingTime.start, pendingTime.minutes, "today")}>
            Just today
          </button>
          <button type="button" className="tp-btn" onClick={() => applyTime(pendingTime.blockId, pendingTime.start, pendingTime.minutes, "every")}>
            Every time
          </button>
          <button type="button" className="bk-x" aria-label="Cancel" onClick={() => setPendingTime(null)}>
            ×
          </button>
        </div>
      )}

      <Timeline
        list={list}
        booked={booked}
        freeOf={freeOf}
        from={from}
        to={to}
        laneMap={laneMap}
        nowMinute={isToday ? minute : null}
        currentId={current?.block.id ?? null}
        readOnly={readOnly}
        onGap={openGap}
        onOpen={id => setSheet({ mode: "edit", blockId: id })}
        onTime={(b, start, minutes) => proposeTime(b.block, start, minutes)}
      />
      {!list.length && <p className="bk-muted bk-empty">No blocks on this day. Tap the day to add one, or + Block.</p>}

      <details className="bk-settings">
        <summary>Settings</summary>
        <label className="bk-switch">
          <input
            type="checkbox"
            checked={store.shareNotesWithAI === true}
            disabled={readOnly}
            onChange={e => change(w => ({ ...w, blocks: { ...blocksOf(w), shareNotesWithAI: e.target.checked } }))}
          />
          <span>Let Claude and other AIs read block notes</span>
        </label>
        <p className="bk-muted">Off by default. Block names and times are shared with your connectors like the rest of your day; notes only when this is on.</p>
      </details>

      {sheet && (
        <BlockSheet
          key={sheet.mode === "edit" ? sheet.blockId : `new-${sheet.start}`}
          sheet={sheet}
          workspace={workspace}
          tasks={tasks}
          day={day}
          today={today}
          readOnly={readOnly}
          onClose={() => setSheet(null)}
          change={change}
          withUndo={withUndo}
        />
      )}
    </section>
  );
}

/** "1h 35m free", or "no free time". */
export function freeWords(minutes: number): string {
  return minutes > 0 ? `${formatCompactDuration(minutes)} free` : "no free time";
}

/** A task's time under its block: "10am–12pm · booked · repeats". */
export function taskWhen(t: DayTask): string {
  return [t.start === null ? "no time yet" : spanText(t.start, t.end!), t.done ? "done" : t.booked ? "booked" : "", t.repeating ? "repeats" : ""].filter(Boolean).join(" · ");
}

export function DoneCard({ name, minutes, reward, onNote, onClose }: { name: string; minutes: number; reward?: string; onNote: () => void; onClose: () => void }) {
  return (
    <div className="bk-done" role="status">
      <div className="bk-done-top">
        <span className="bk-done-name">✓ {name} done</span>
        <button type="button" className="bk-x" aria-label="Dismiss" onClick={onClose}>
          ×
        </button>
      </div>
      <p>{doneText(name, minutes, undefined).replace(`${name} done. `, "")}</p>
      {reward && <p className="bk-reward">Your reward: {reward}</p>}
      <button type="button" className="tp-btn" onClick={onNote}>
        Where are you up to?
      </button>
    </div>
  );
}

export function NowCard({
  b,
  free,
  children,
  onOpen,
  minute,
  note,
  readOnly,
  onTick,
  onDone,
  onMore,
  onStop,
}: {
  b: DayBlock;
  /** Free minutes left in it. */
  free: number;
  /** Its tasks. */
  children?: React.ReactNode;
  /** Tap the name to open the block. */
  onOpen?: () => void;
  minute: number;
  note: string | null;
  readOnly: boolean;
  onTick: (i: number) => void;
  onDone: () => void;
  onMore: () => void;
  onStop: () => void;
}) {
  const left = b.end - minute;
  const pct = Math.max(0, Math.min(100, ((minute - b.start) / Math.max(1, b.end - b.start)) * 100));
  return (
    <div className={`bk-now bk-c-${b.block.colour}`} aria-label={`Now: ${b.block.name}`}>
      <div className="bk-now-top">
        <span className="bk-tag">Now</span>
        <button type="button" className="bk-now-name" onClick={onOpen}>
          {b.block.icon ? `${b.block.icon} ` : ""}
          {b.block.name}
        </button>
        <span className="bk-now-left">{formatCompactDuration(left)} left</span>
      </div>
      <div className="bk-progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="bk-card-top">
        <span>{spanText(b.start, b.end)}</span>
        <span className="bk-free">{freeWords(free)}</span>
      </div>
      {note && <p className="bk-lasttime">Last time: {note}</p>}
      {b.block.steps.length > 0 && (
        <ul className="bk-steps">
          {b.block.steps.map((s, i) => (
            <li key={i}>
              <label>
                <input type="checkbox" checked={b.ticks.includes(i)} disabled={readOnly} onChange={() => onTick(i)} />
                <span>{s}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {children}
      {!readOnly && (
        <div className="bk-now-actions">
          <button type="button" className="tp-btn tp-btn-primary" onClick={onDone}>
            Done
          </button>
          <button type="button" className="tp-btn" onClick={onMore}>
            +10 min
          </button>
          <button type="button" className="tp-btn" onClick={onStop}>
            Stop
          </button>
        </div>
      )}
    </div>
  );
}

function Timeline({
  list,
  booked,
  freeOf,
  from,
  to,
  laneMap,
  nowMinute,
  currentId,
  readOnly,
  onGap,
  onOpen,
  onTime,
}: {
  list: DayBlock[];
  booked: ReturnType<typeof bookedOutlines>;
  freeOf: ReadonlyMap<string, number>;
  from: number;
  to: number;
  laneMap: Map<string, { lane: number; of: number }>;
  nowMinute: number | null;
  currentId: string | null;
  readOnly: boolean;
  onGap: (minute: number) => void;
  onOpen: (blockId: string) => void;
  onTime: (b: DayBlock, start: number, minutes: number) => void;
}) {
  const colRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: "move" | "resize"; y0: number; moved: boolean; pointer: number } | null>(null);
  const [ghost, setGhost] = useState<{ id: string; start: number; end: number } | null>(null);
  const hours: number[] = [];
  for (let h = from; h <= to; h += 60) hours.push(h);
  const y = (m: number) => (m - from) * PX_PER_MIN;
  const snap = (dy: number) => Math.round(dy / PX_PER_MIN / 5) * 5;

  function down(e: React.PointerEvent, b: DayBlock, mode: "move" | "resize") {
    if (readOnly) return;
    e.stopPropagation();
    drag.current = { id: b.block.id, mode, y0: e.clientY, moved: false, pointer: e.pointerId };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 8) return;
    if (!d.moved) {
      d.moved = true;
      (e.target as Element).setPointerCapture?.(e.pointerId);
    }
    const b = list.find(x => x.block.id === d.id);
    if (!b) return;
    const delta = snap(dy);
    if (d.mode === "move") setGhost({ id: d.id, start: b.start + delta, end: b.end + delta });
    else setGhost({ id: d.id, start: b.start, end: Math.max(b.start + 5, b.end + delta) });
  }
  function up(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.pointer !== e.pointerId) return;
    const b = list.find(x => x.block.id === d.id);
    if (!b) return;
    if (!d.moved) {
      if (d.mode === "move") onOpen(d.id);
      return;
    }
    const g = ghost;
    setGhost(null);
    if (g && (g.start !== b.start || g.end !== b.end)) onTime(b, Math.max(0, g.start), g.end - g.start);
  }

  return (
    <div className="bk-timeline" style={{ height: y(to) + 8 }}>
      <div className="bk-hours" aria-hidden="true">
        {hours.map(h => (
          <span key={h} className="bk-hour" style={{ top: y(h) }}>
            {formatTime(minutesToTime(h % 1440)).replace(":00", "")}
          </span>
        ))}
      </div>
      <div
        ref={colRef}
        className="bk-col"
        onClick={e => {
          if (e.target !== colRef.current) return;
          const rect = colRef.current.getBoundingClientRect();
          onGap(from + (e.clientY - rect.top) / PX_PER_MIN);
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null;
          setGhost(null);
        }}
      >
        {hours.map(h => (
          <span key={h} className="bk-line" style={{ top: y(h) }} aria-hidden="true" />
        ))}
        {list.map(b => {
          const g = ghost?.id === b.block.id ? ghost : null;
          const start = g?.start ?? b.start;
          const end = g?.end ?? b.end;
          const lane = laneMap.get(b.block.id) ?? { lane: 0, of: 1 };
          const phase = nowMinute === null ? "coming" : phaseOf(b, nowMinute);
          const isCurrent = currentId === b.block.id;
          return (
            <div
              key={b.block.id}
              role="button"
              tabIndex={0}
              aria-label={`${b.block.name}, ${rangeText(b.start, b.end)}, ${freeWords(freeOf.get(b.block.id) ?? 0)}${isCurrent ? ", on now" : ""}`}
              className={`bk-block bk-c-${b.block.colour}${isCurrent ? " bk-current" : ""}${phase === "past" ? " bk-past" : ""}${g ? " bk-dragging" : ""}`}
              style={{ top: y(start), height: Math.max(22, (end - start) * PX_PER_MIN - 2), left: `${(lane.lane / lane.of) * 100}%`, width: `calc(${100 / lane.of}% - 4px)` }}
              onPointerDown={e => down(e, b, "move")}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(b.block.id);
                }
              }}
            >
              <span className="bk-card-top">
                <span className="bk-block-name">
                  {b.block.icon ? `${b.block.icon} ` : ""}
                  {b.block.name}
                </span>
                {!g && <span className="bk-free">{freeWords(freeOf.get(b.block.id) ?? 0)}</span>}
              </span>
              <span className="bk-block-time">
                {rangeText(start, end)}
                {b.changedToday ? " · today only" : ""}
                {b.done ? " · ✓ done" : ""}
                {isCurrent && nowMinute !== null ? ` · ${timeLeftText(b.end - nowMinute)}` : ""}
              </span>
              {!readOnly && <span className="bk-resize" aria-hidden="true" onPointerDown={e => down(e, b, "resize")} />}
            </div>
          );
        })}
        {nowMinute !== null && nowMinute >= from && nowMinute <= to && <span className="bk-nowline" style={{ top: y(nowMinute) }} aria-hidden="true" />}
      </div>
      <div className="bk-booked" aria-label="Booked tasks">
        {booked.map(t => (
          <span key={`${t.taskId}-${t.start}`} className="bk-outline" style={{ top: y(t.start), height: Math.max(18, (t.end - t.start) * PX_PER_MIN - 2) }} title={`${t.title}, ${rangeText(t.start, t.end)}`}>
            {t.title}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BlockSheet({
  sheet,
  workspace,
  tasks,
  day: openedDay,
  today,
  readOnly,
  onClose,
  change,
  withUndo,
  tabs,
  onAdded,
}: {
  sheet: NonNullable<Sheet>;
  workspace: Workspace;
  tasks: Task[];
  day: string;
  today: string;
  readOnly: boolean;
  onClose: () => void;
  change: (update: (w: Workspace) => Workspace) => boolean;
  withUndo: (text: string, update: (w: Workspace) => Workspace) => void;
  /** From the + button: Task · Event · Block on top, inside that dialog, with a Day to pick. */
  tabs?: (now: { title: string; date: string; start: string; end: string }) => React.ReactNode;
  onAdded?: (message: string) => void;
}) {
  const [day, setDay] = useState(openedDay);
  const store = blocksOf(workspace);
  const block = sheet.mode === "edit" ? store.blocks.find(b => b.id === sheet.blockId) ?? null : null;
  const todays = block ? dayBlocks(store, day).find(b => b.block.id === block.id) : undefined;
  const startMin = sheet.mode === "new" ? sheet.start : todays?.start ?? timeToMinutes(block?.start ?? "09:00");
  const endMin = sheet.mode === "new" ? sheet.start + sheet.minutes : todays?.end ?? startMin + (block?.minutes ?? 60);
  const [name, setName] = useState(block?.name ?? (sheet.mode === "new" ? (sheet.name ?? "").slice(0, 60) : ""));
  const [start, setStart] = useState(minutesToTime(startMin % 1440));
  const [end, setEnd] = useState(minutesToTime(endMin % 1440));
  const [repeat, setRepeat] = useState<number[]>(block?.repeat ?? []);
  const [colour, setColour] = useState<BlockColour | null>(block?.colour ?? null);
  const [icon, setIcon] = useState<string | null>(block?.icon ?? null);
  const [cues, setCues] = useState<BlockCueSettings>(block?.cues ?? { headsUpMinutes: 10, spoken: true, timeLeft: false, strength: "normal", vary: false, job: "", ignoreQuiet: false });
  const [taskId, setTaskId] = useState<string>(block?.linkedTaskId ?? "");
  const [projectId, setProjectId] = useState<string>(block?.linkedProjectId ?? "");
  const [steps, setSteps] = useState((block?.steps ?? []).join("\n"));
  const [reward, setReward] = useState(block?.reward ?? "");
  const [noteText, setNoteText] = useState("");
  const [askScope, setAskScope] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  const s = timeToMinutes(start);
  let e = timeToMinutes(end);
  if (e <= s) e += 24 * 60; // runs past midnight
  const minutes = e - s;
  const warning = name.trim() ? overlapWarning(store, day, { id: block?.id, start: s, end: e }) : null;
  const names = recentNames(store);
  const openTasks = tasks.filter(t => t.state !== "done").slice().sort((a, b) => a.title.localeCompare(b.title));
  const projects = workspace.projects.filter(p => p.status === "active").slice().sort((a, b) => a.title.localeCompare(b.title));
  const notes = block ? notesFor(store, block.id) : [];
  const stepList = steps.split("\n").map(x => x.trim()).filter(Boolean);

  const details = () => ({
    repeat,
    ...(colour ? { colour } : {}),
    icon,
    cues,
    linkedTaskId: taskId || null,
    linkedProjectId: projectId || null,
    steps: stepList,
    reward: reward.trim() || null,
  });

  function save(scope?: "today" | "every") {
    if (!name.trim()) {
      setError("Give the block a name.");
      return;
    }
    if (minutes < 5) {
      setError("A block needs at least 5 minutes.");
      return;
    }
    if (stepList.length > BLOCK_STEP_LIMIT) {
      setError(`Up to ${BLOCK_STEP_LIMIT} steps.`);
      return;
    }
    const at = adelaideTimestamp();
    if (!block) {
      if (!change(w => addBlock(w, { name, start, minutes, firstDate: day, ...details() }, newId("blk"), at))) {
        setError("That was not saved. Check sync and try again.");
        return;
      }
      onAdded?.(`Block added: ${name.trim()} · ${rangeText(s, e)}`);
      onClose();
      return;
    }
    const timeChanged = todays ? s !== todays.start || e !== todays.end : true;
    if (timeChanged && block.repeat.length && !scope) {
      setAskScope(true);
      return;
    }
    change(w => {
      let next = updateBlock(w, block.id, { name, ...details() }, "every", day, at);
      if (timeChanged) next = updateBlock(next, block.id, { start, minutes }, scope ?? "every", day, at);
      return next;
    });
    onClose();
  }

  function saveNote() {
    if (!block || !noteText.trim()) return;
    const at = adelaideTimestamp();
    change(w => addNote(w, { id: newId("note"), blockId: block.id, date: day > today ? today : day, text: noteText.trim().slice(0, BLOCK_NOTE_LIMIT), source: "typed", createdAt: at, clearedAt: null }));
    setNoteText("");
  }

  const setCue = <K extends keyof BlockCueSettings>(key: K, value: BlockCueSettings[K]) => setCues(c => ({ ...c, [key]: value }));

  const repeatField = (
          <div className="bk-field">
            <span className="bk-label">Repeat</span>
            <div className="bk-chips" role="group" aria-label="Repeat on">
              {WEEKDAYS.map(w => (
                <button
                  key={w.d}
                  type="button"
                  aria-pressed={repeat.includes(w.d)}
                  aria-label={DAY_NAMES[w.d]}
                  className={`bk-day${repeat.includes(w.d) ? " bk-on" : ""}`}
                  onClick={() => setRepeat(r => (r.includes(w.d) ? r.filter(x => x !== w.d) : [...r, w.d]))}
                  disabled={readOnly}
                >
                  {w.label}
                </button>
              ))}
            </div>
            <span className="bk-muted">{repeat.length ? "" : "None ticked = this day only."}</span>
          </div>
  );

  const body = (
      <div className={tabs ? "bk-embedded" : "bk-sheet"}>
        {tabs ? (
          tabs({ title: name, date: day, start, end })
        ) : (
        <div className="bk-sheet-head">
          <h2 className="bk-sheet-title">{block ? block.name : "New block"}</h2>
          <button type="button" className="bk-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        )}
        {block && todays && day === today && phaseOf(todays, adelaideClock().minutes) !== "coming" && (
          <div className="bk-field">
            <label htmlFor="bk-note">Where are you up to?</label>
            <div className="bk-row">
              <input id="bk-note" value={noteText} maxLength={BLOCK_NOTE_LIMIT} placeholder="One line for next time" onChange={x => setNoteText(x.target.value)} disabled={readOnly} />
              <button type="button" className="tp-btn" disabled={readOnly || !noteText.trim()} onClick={saveNote}>
                Save note
              </button>
            </div>
            <div className="bk-row">
              {todays.done ? (
                <>
                  <span className="bk-done-mark">✓ Done{block.reward ? ` · Your reward: ${block.reward}` : ""}</span>
                  <button type="button" className="tp-btn" disabled={readOnly} onClick={() => change(w => markDone(w, block.id, today, adelaideClock().minutes, adelaideTimestamp(), false))}>
                    Not done
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="tp-btn"
                  disabled={readOnly}
                  onClick={() => {
                    if (change(w => markDone(w, block.id, today, adelaideClock().minutes, adelaideTimestamp()))) playDoneChime();
                  }}
                >
                  Done ✓
                </button>
              )}
            </div>
          </div>
        )}
        <div className="bk-field">
          <label htmlFor="bk-name">Name</label>
          <input id="bk-name" value={name} maxLength={60} onChange={x => setName(x.target.value)} disabled={readOnly} autoFocus={!block} />
          <div className="bk-chips">
            {names.map(n => (
              <button key={n} type="button" className={`tp-chip bk-chipbtn${name === n ? " bk-on" : ""}`} onClick={() => setName(n)} disabled={readOnly}>
                {n}
              </button>
            ))}
          </div>
        </div>
        {tabs && (
          <div className="bk-field">
            <label htmlFor="bk-day">Day</label>
            <input id="bk-day" type="date" value={day} onChange={x => setDay(x.target.value || day)} disabled={readOnly} />
          </div>
        )}
        <div className="bk-row">
          <div className="bk-field">
            <label htmlFor="bk-start">Start</label>
            <input id="bk-start" type="time" value={start} step={300} onChange={x => setStart(x.target.value || start)} disabled={readOnly} />
          </div>
          <div className="bk-field">
            <label htmlFor="bk-end">End</label>
            <input id="bk-end" type="time" value={end} step={300} onChange={x => setEnd(x.target.value || end)} disabled={readOnly} />
          </div>
        </div>
        <p className="bk-muted">{rangeText(s, e)}{block ? ` · ${repeatText(block)}` : ""}</p>
        {warning && <p className="bk-warn">{warning}</p>}
        {tabs && repeatField}

        <details className="bk-more">
          <summary>More</summary>
          {!tabs && repeatField}
          <div className="bk-field">
            <span className="bk-label">Colour</span>
            <div className="bk-chips" role="group" aria-label="Colour">
              {BLOCK_COLOURS.map(c => (
                <button key={c} type="button" aria-pressed={colour === c} aria-label={c} className={`bk-swatch bk-c-${c}${colour === c ? " bk-on" : ""}`} onClick={() => setColour(c)} disabled={readOnly} />
              ))}
            </div>
          </div>
          <div className="bk-field">
            <span className="bk-label">Icon</span>
            <div className="bk-chips" role="group" aria-label="Icon">
              <button type="button" className={`bk-icon${icon === null ? " bk-on" : ""}`} onClick={() => setIcon(null)} disabled={readOnly}>
                None
              </button>
              {BLOCK_ICONS.map(i => (
                <button key={i} type="button" aria-pressed={icon === i} className={`bk-icon${icon === i ? " bk-on" : ""}`} onClick={() => setIcon(i)} disabled={readOnly}>
                  {i}
                </button>
              ))}
            </div>
          </div>
          <fieldset className="bk-cues">
            <legend>Cues</legend>
            <div className="bk-field">
              <label htmlFor="bk-hu">Heads-up before the end</label>
              <select id="bk-hu" value={cues.headsUpMinutes} onChange={x => setCue("headsUpMinutes", Number(x.target.value))} disabled={readOnly}>
                <option value={0}>None</option>
                <option value={5}>5 min</option>
                <option value={10}>10 min</option>
                <option value={15}>15 min</option>
              </select>
              <span className="bk-muted">No heads-up in blocks under 20 minutes.</span>
            </div>
            <div className="bk-field">
              <label htmlFor="bk-job">Heads-up job</label>
              <input id="bk-job" value={cues.job} maxLength={120} placeholder="e.g. save and tidy the bench" onChange={x => setCue("job", x.target.value)} disabled={readOnly} />
            </div>
            <div className="bk-field">
              <span className="bk-label">Strength</span>
              <div className="bk-chips" role="radiogroup" aria-label="Strength">
                {(["gentle", "normal", "tough"] as BlockStrength[]).map(k => (
                  <button key={k} type="button" role="radio" aria-checked={cues.strength === k} className={`tp-btn${cues.strength === k ? " bk-on" : ""}`} onClick={() => setCue("strength", k)} disabled={readOnly}>
                    {k === "gentle" ? "Gentle" : k === "normal" ? "Normal" : "Tough"}
                  </button>
                ))}
              </div>
              <span className="bk-muted">
                {cues.strength === "gentle"
                  ? "A buzz and a notification."
                  : cues.strength === "normal"
                    ? "A buzz, a sound and speech."
                    : "Start and Stop ring full screen until you do the job (say the line, or tap I'm starting). Stop now appears after 60 seconds."}
              </span>
            </div>
            <label className="bk-switch">
              <input type="checkbox" checked={cues.spoken} onChange={x => setCue("spoken", x.target.checked)} disabled={readOnly} />
              <span>Speak cues</span>
            </label>
            <label className="bk-switch">
              <input type="checkbox" checked={cues.timeLeft} onChange={x => setCue("timeLeft", x.target.checked)} disabled={readOnly} />
              <span>Say the time left (every 15 min up to an hour, 30 for longer)</span>
            </label>
            <label className="bk-switch">
              <input type="checkbox" checked={cues.vary} onChange={x => setCue("vary", x.target.checked)} disabled={readOnly} />
              <span>Vary the heads-up (up to 3 min earlier), wording and buzz</span>
            </label>
            <label className="bk-switch">
              <input type="checkbox" checked={cues.ignoreQuiet} onChange={x => setCue("ignoreQuiet", x.target.checked)} disabled={readOnly} />
              <span>Cue in quiet hours too</span>
            </label>
          </fieldset>
          <div className="bk-field">
            <label htmlFor="bk-reward">Reward when done (optional)</label>
            <input id="bk-reward" value={reward} maxLength={BLOCK_REWARD_LIMIT} placeholder="e.g. coffee, 10 min on my phone" onChange={x => setReward(x.target.value)} disabled={readOnly} />
            <p className="bk-muted">Shown and said when you tap Done.</p>
            <label htmlFor="bk-steps">Steps inside the block (one a line, up to {BLOCK_STEP_LIMIT})</label>
            <textarea id="bk-steps" rows={3} value={steps} onChange={x => setSteps(x.target.value)} disabled={readOnly} />
          </div>
          <div className="bk-field">
            <label htmlFor="bk-task">Linked task</label>
            <select id="bk-task" value={taskId} onChange={x => setTaskId(x.target.value)} disabled={readOnly}>
              <option value="">None</option>
              {openTasks.map(t => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div className="bk-field">
            <label htmlFor="bk-project">Linked project</label>
            <select id="bk-project" value={projectId} onChange={x => setProjectId(x.target.value)} disabled={readOnly}>
              <option value="">None</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <span className="bk-muted">Links are one way: finishing a block never changes the task.</span>
          </div>
        </details>

        {notes.length > 0 && (
          <details className="bk-more">
            <summary>Notes ({notes.length})</summary>
            <ul className="bk-notes">
              {notes.map(n => (
                <li key={n.id} className={n.clearedAt ? "bk-cleared" : ""}>
                  <span className="bk-muted">{dayLabel(n.date, today)} · {n.source === "voice" ? "said" : "typed"}</span>
                  <span>{n.text}</span>
                  {!n.clearedAt && !readOnly && (
                    <button type="button" className="bk-link" onClick={() => change(w => clearNote(w, n.id, adelaideTimestamp()))}>
                      Clear
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}

        {error && <p className="bk-warn" role="alert">{error}</p>}
        {askScope ? (
          <div className="bk-row" role="group" aria-label="Change just today or every time">
            <button type="button" className="tp-btn bk-primary" onClick={() => save("today")}>
              Just today
            </button>
            <button type="button" className="tp-btn bk-primary" onClick={() => save("every")}>
              Every time
            </button>
          </div>
        ) : (
          !readOnly && (
            <button type="button" className="tp-btn bk-primary" onClick={() => save()}>
              Save
            </button>
          )
        )}
        {block && !readOnly && (
          <div className="bk-row bk-foot">
            {todays && (
              <button
                type="button"
                className="bk-link"
                onClick={() => {
                  withUndo(`${block.name} skipped ${dayLabel(day, today).toLowerCase()}.`, w => skipToday(w, block.id, day));
                  onClose();
                }}
              >
                Skip {day === today ? "today" : "this day"}
              </button>
            )}
            {confirmDelete ? (
              <>
                <span className="bk-muted">{notes.length ? "It has notes, so it's retired and the notes are kept." : "Delete this block?"}</span>
                <button
                  type="button"
                  className="tp-btn"
                  onClick={() => {
                    withUndo(`${block.name} ${notes.length ? "retired" : "deleted"}.`, w => deleteBlock(w, block.id, adelaideTimestamp()).workspace);
                    onClose();
                  }}
                >
                  {notes.length ? "Retire" : "Delete"}
                </button>
                <button type="button" className="bk-link" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className="bk-link" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            )}
          </div>
        )}
      </div>
  );
  if (tabs) return body;
  return (
    <div className="bk-overlay" role="dialog" aria-modal="true" aria-label={block ? `Edit ${block.name}` : "New block"}>
      <button type="button" className="bk-scrim" aria-label="Close" onClick={onClose} />
      {body}
    </div>
  );
}
