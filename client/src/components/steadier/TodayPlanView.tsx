import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import BookTimePane from "./BookTimePane";
import DayListView from "./DayListView";
import { JobPhoto, JustFive, PieTimer, useAids } from "./TimeAids";
import { wrapUps } from "../../domain/blockAids";
import { iconTitle } from "../../domain/taskIcon";
import { dayList } from "../../domain/dayList";
import type { BookChoice } from "../../domain/bookTime";
import { ChevronRight, Info, Unlink } from "lucide-react";
import { toast } from "sonner";
import { adelaideTimestamp } from "../../../../shared/time";
import { adelaideClock, DEFAULT_PLANNING, timeToMinutes } from "../../domain/time";
import { actNow, nextCandidates, type ActItem, type Here } from "../../domain/todayTop";
import { entryTitle, jobItem, minutesText } from "../../domain/areas";
import { ContactActions } from "./AreasParts";
import { placesOf } from "../../domain/places";
import type { UpkeepItem } from "../../domain/assets";
import { poolTasks } from "../../domain/anchorPlanning";
import {
  clockText,
  delta,
  keepGoing,
  LATE_THRESHOLD_MINUTES,
  removePrerequisites,
  todayPlan,
  type Chip,
  type NowRow,
  type TodayRow,
} from "../../domain/todayPlan";
import type { Task, Workspace } from "../../domain/types";
import CardDotsMark from "./CardDotsMark";
import PhotoCountMark from "./PhotoCountMark";
import { photosOf } from "../../domain/photos";
import ListProgressMark, { hasListProgress } from "./ListProgressMark";
import { attachedWithoutRun, newListRunId, startRun } from "../../domain/lists";

/** One Tidy-up row: a plain name, a one-line subtitle, its count. */
export interface TidyRow {
  key: string;
  label: string;
  /** One line under the name saying what it is. */
  sub: string;
  count: number;
  onOpen: () => void;
}

interface Props {
  workspace: Workspace;
  tasks: Task[];
  readOnly: boolean;
  /** Your day: the barrel at the top of the page. */
  drum?: (day: string, onDay: (day: string) => void, onOpenBlock: (blockId: string) => void) => ReactNode;
  /** + Add on a free gap in the day. */
  onAddAt?: (date: string, minute: number) => void;
  /** Says what just happened, with Undo. */
  onUndoToast?: (message: string) => void;
  /** Tidy-up rows above zero: Still right?, Not linked up, Weekly reset and the like. */
  tidy: TidyRow[];
  /** Under Tidy-up: requests from Claude or Grok waiting for your OK (renders nothing when there are none). */
  afterTidy?: ReactNode;
  /** The Pool under Next thing: the rest of what's ready, folded until asked. Gets the tasks already shown above, so nothing shows twice. */
  pool?: (shownIds: string[]) => ReactNode;
  /** All work, folded at the bottom of the page. */
  allWork?: ReactNode;
  /** Where the phone is, when location is on (for "You're at …" and "Near …"). */
  here?: Here | null;
  /** Open an upkeep item that's due (Assets). */
  onUpkeep?: (item: UpkeepItem) => void;
  /** Book a client job after a call: an editable task draft linked to the job. */
  onBook?: (item: UpkeepItem) => void;
  /** Open Areas & Upkeep (the "Next:" line). */
  onOpenUpkeep?: () => void;
  /** Work: today's client visits not yet saved, each opening its service card. */
  workVisits?: { siteId: string; text: string }[];
  onOpenVisit?: (siteId: string) => void;
  /** The weekday check-in line, shown at the top when a question is set. */
  checkIn?: ReactNode;
  /** The task the check-in is asking about right now; left out of the Today list until answered or put off. */
  askingTaskId?: string | null;
  onDone: (id: string) => boolean;
  onFinishedEarly: (task: Task) => boolean;
  onStart: (task: Task) => void;
  onOpenFocus: () => void;
  onOpen: (task: Task) => void;
  /** Book a time / Just the day on a Next thing suggestion. */
  onBookTask?: (taskId: string, choice: BookChoice) => boolean;
  onMove: (task: Task) => void;
  onDrop: (id: string) => boolean;
  onMutate: (change: (w: Workspace) => Workspace) => boolean | void;
  /** Make a task today's Next thing (WHEN trigger + one small DO action). */
  onChoose: (taskId: string, when: string, doAction: string) => boolean;
  /** Open a list directly from a card's list progress. */
  onOpenList?: (templateId: string) => void;
}

/** One line behind each section's i (owner, 30 Nov 2026). */
export const SECTION_INFO = {
  act: "Only what you can do today: due or overdue, a booking that slipped, upkeep due, and tasks at the place you're at. Deal with them and it goes away.",
  tidy: "Housekeeping that can wait: Still right?, Not linked up, Weekly reset, Not set up, No Why yet and Waiting for your OK. Tap a row to deal with it.",
  now: "A booking in progress or your focus timer. Shows only while something is running.",
  next: "The one thing you've picked to do next. Until you pick, up to three that fit now are suggested, with why. They're in no order.",
  anyTime: "Dated for today with no clock time. Do them whenever suits.",
  day: "Roll the weeks and days to pick a day; its blocks, bookings and free time show underneath and stay until you tap Back to today. Day, Week and Month change the view under the barrels.",
} as const;

/** A section label in plain words with its one-line explanation behind the i. */
export function SectionLabel({ title, info, count, sub }: { title: string; info: string; count?: number; sub?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="tp-head">
        <div className="tp-label-wrap">
          <h2 className="tp-label">
            {title}
            {count !== undefined && count > 0 && <span className="tp-count">{count}</span>}
          </h2>
          {sub && <span className="tp-label-sub">{sub}</span>}
        </div>
        <button
          type="button"
          className="tp-info-button"
          aria-label={`What ${title.split(" · ")[0]} is`}
          aria-expanded={open}
          onClick={() => setOpen(v => !v)}
        >
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <p className="tp-info" role="note">
          {info}
        </p>
      )}
    </>
  );
}

/** "in 25 min" / "in 1h 22m". */
export function inText(minutes: number): string {
  return minutes >= 60 ? `in ${delta(minutes)}` : `in ${minutes} min`;
}

/** Agenda card height: grows with length, capped so one long block can't take the screen. */
export function agendaHeight(minutes: number): number {
  return Math.round(52 + Math.min(1, Math.max(0, (minutes - 30) / 150)) * 44);
}

function DoneCircle({ done, title, disabled, onDone }: { done: boolean; title: string; disabled: boolean; onDone: () => void }) {
  if (done)
    return (
      <span className="tp-circle" role="img" aria-label={`Done: ${title}`}>
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" className="tp-circle-fill" />
          <path d="M7 12.5l3 3 7-7" className="tp-circle-tick" />
        </svg>
      </span>
    );
  return (
    <button type="button" className="tp-circle" aria-label={`Done: ${title}`} disabled={disabled} onClick={onDone}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" className="tp-circle-ring" />
      </svg>
    </button>
  );
}


function Chips({ chips }: { chips: Chip[] }) {
  if (!chips.length) return null;
  return (
    <span className="tp-chips">
      {chips.map(chip => (
        <span key={chip.kind} className={`tp-chip${chip.red ? " tp-chip--red" : ""}`}>
          {chip.text}
        </span>
      ))}
    </span>
  );
}

function rowClass(row: TodayRow, extra = ""): string {
  return [
    "tp-row",
    row.green ? "tp-green" : "",
    "",
    row.suggested ? "tp-suggested" : "",
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

function RowMain({ row, tasks, time, onOpen, workspace, onOpenList }: { row: TodayRow; tasks: Task[]; time: string; onOpen: () => void; workspace?: Workspace; onOpenList?: (templateId: string) => void }) {
  const list = hasListProgress(workspace, row.task.id);
  return (
    <button type="button" className="tp-row-main" onClick={onOpen}>
      <span className="tp-time">{time}</span>
      <span className="tp-title-wrap">
        <span className="tp-title">{iconTitle(row.task)}</span>
        {(row.label || row.suggested || row.chips.length > 0 || row.brokenLink || row.faded || list || photosOf(row.task).length > 0 || row.leaveBy !== null) && (
          <span className="tp-signals">
            {row.leaveBy !== null && <span className="tp-meta tp-leave">leave by {clockText(row.leaveBy)}</span>}
            <Chips chips={row.chips} />
            <ListProgressMark workspace={workspace} id={row.task.id} chipCount={row.chips.length} onOpenList={onOpenList} />
            <PhotoCountMark task={row.task} />
            {row.brokenLink && <Unlink size={16} className="tp-broken" role="img" aria-label="Missing its Goal Outcome or Imperative link" />}
            {row.faded && <CardDotsMark task={row.task} tasks={tasks} />}
            {(row.label || row.suggested) && (
              <span className="tp-meta">
                {[row.label, row.suggested ? "suggested · tap to confirm" : null].filter(Boolean).join(" · ")}
              </span>
            )}
          </span>
        )}
      </span>
      <ChevronRight size={16} className="tp-open" aria-hidden="true" />
    </button>
  );
}

const OFFER_KEY = "steadier.listOffer.notNow.v1";

/**
 * On the Now card: a task with a list attached offers to start a run of it.
 * "Not now" folds it away for that task today.
 */
function ListOffer({
  workspace,
  taskId,
  readOnly,
  onMutate,
}: {
  workspace: Workspace;
  taskId: string;
  readOnly: boolean;
  onMutate: Props["onMutate"];
}) {
  const day = adelaideClock().date;
  const key = `${OFFER_KEY}:${day}:${taskId}`;
  const [notNow, setNotNow] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const template = attachedWithoutRun(workspace, "task", taskId)[0];
  if (!template || notNow || readOnly) return null;
  return (
    <div className="tp-list-offer">
      <span>Start the {template.title} list too?</span>
      <span className="tp-list-offer-actions">
        <button
          type="button"
          className="tp-btn tp-btn-primary"
          onClick={() => {
            const ok = onMutate(w => startRun(w, newListRunId(), template.id, adelaideTimestamp(), { kind: "task", id: taskId }));
            if (ok !== false) toast(`${template.title} started.`);
          }}
        >
          Start list
        </button>
        <button
          type="button"
          className="lv-link"
          onClick={() => {
            try {
              globalThis.localStorage?.setItem(key, "1");
            } catch {
              /* without storage it simply stays */
            }
            setNotNow(true);
          }}
        >
          Not now
        </button>
      </span>
    </div>
  );
}

export default function TodayPlanView(p: Props) {
  const [clock, setClock] = useState(() => adelaideClock());
  /** Another day picked on the barrels; null = today, whatever the date is. */
  const [picked, setPicked] = useState<string | null>(null);
  const [blockId, setBlockId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickId, setPickId] = useState<string | null>(null);
  const [bookId, setBookId] = useState<string | null>(null);
  const [pickDo, setPickDo] = useState("");
  const [showAllPool, setShowAllPool] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setClock(adelaideClock()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const plan = useMemo(
    () => todayPlan(p.workspace, p.tasks, clock.date, clock.minutes),
    [p.workspace, p.tasks, clock.date, clock.minutes]
  );
  const minute = clock.minutes;
  const day = picked ?? clock.date;
  const isToday = day === clock.date;
  const pickDay = (next: string) => setPicked(next === adelaideClock().date ? null : next);
  const list = useMemo(
    () => dayList(p.workspace, p.tasks, day, clock.date, clock.minutes, new Set(plan.now.map(n => n.task.id))),
    [p.workspace, p.tasks, day, clock.date, clock.minutes, plan]
  );
  // Never twice: a task already under one of today's blocks isn't listed again in Any time today.
  const waiting = new Set(isToday ? [list.current, ...list.past, ...list.ahead].flatMap(e => (e?.kind === "block" ? e.tasks : [])).filter(t => t.start === null).map(t => t.taskId) : []);
  // A flexible one with a time is in the day list above, at its time.
  const anyTime = plan.anyTime.filter(row => !waiting.has(row.task.id) && !(row.task.schedule.time && row.task.schedule.date === clock.date));
  /** In a wrap-up card: shown there and nowhere else. */
  const wrapped = useMemo(
    () => new Set(wrapUps(p.workspace, p.tasks, clock.date, clock.minutes, p.askingTaskId).flatMap(w => w.tasks.map(t => t.taskId))),
    [p.workspace, p.tasks, clock.date, clock.minutes, p.askingTaskId]
  );
  const pie = useAids().settings.pie;
  const tidy = p.tidy.filter(row => row.count > 0);
  const tidyTotal = tidy.reduce((sum, row) => sum + row.count, 0);

  const keep = (row: TodayRow) => {
    if (p.readOnly) return;
    const stamp = adelaideTimestamp();
    const ok = p.onMutate(w => ({
      ...w,
      tasks: w.tasks.map(t => (t.id === row.task.id ? keepGoing(t, clock.date, minute, row.likelyEnd, stamp) : t)),
    }));
    if (ok === false) toast.error("That wasn't saved. Check sync and try again.");
  };
  const drop = (task: Task) => {
    if (p.readOnly) return;
    if (!window.confirm(`Drop “${task.title}” from today? It stays in All work; nothing is deleted.`)) return;
    p.onDrop(task.id);
  };
  const unblock = (row: TodayRow) => {
    if (p.readOnly) return;
    const titles = row.blockedBy.map(t => t.title);
    if (!window.confirm(`Remove ${titles.length === 1 ? "the prerequisite" : "these prerequisites"} from “${row.task.title}”?\n\n${titles.join("\n")}\n\nThe other task${titles.length === 1 ? " stays" : "s stay"} as ${titles.length === 1 ? "it is" : "they are"}.`)) return;
    const stamp = adelaideTimestamp();
    const ok = p.onMutate(w => ({
      ...w,
      tasks: w.tasks.map(t =>
        t.id === row.task.id ? removePrerequisites(t, row.blockedBy.map(b => b.id), titles, stamp) : t
      ),
    }));
    if (ok === false) toast.error("That wasn't saved. Check sync and try again.");
  };
  const blocked = (row: TodayRow) =>
    row.blockedBy.length > 0 && (
      <div className="tp-extra">
        <p className="tp-blocked">Blocked by: {row.blockedBy.map(t => t.title).join(", ")}</p>
        <div className="tp-actions">
          <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => p.onMove(row.task)}>
            Move it
          </button>
          <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => unblock(row)}>
            Remove prerequisite
          </button>
        </div>
      </div>
    );

  const pool = poolTasks(p.tasks, clock.date, minute);
  const here = p.here ?? null;
  const { items: allActItems, budget } = actNow(p.workspace, p.tasks, plan, clock.date, here);
  const change = (update: (w: Workspace, at: string) => Workspace) => p.onMutate(w => update(w, adelaideTimestamp())) !== false;
  // Never twice: the check-in's task waits there, and comes back here once answered or put off.
  const actItems = allActItems.filter(item => !item.taskId || (item.taskId !== p.askingTaskId && !wrapped.has(item.taskId)));
  const actIds = new Set(allActItems.map(item => item.taskId).filter((id): id is string => Boolean(id)));
  if (p.askingTaskId) actIds.add(p.askingTaskId);
  wrapped.forEach(id => actIds.add(id));
  const candidates = nextCandidates({
    plan,
    pool,
    places: placesOf(p.workspace),
    here,
    minute,
    dayEnd: timeToMinutes((p.workspace.planning ?? DEFAULT_PLANNING).dayEnd),
    exclude: actIds,
  });
  const openAct = (item: ActItem) => {
    if (item.upkeep) {
      p.onUpkeep?.(item.upkeep);
      return;
    }
    const task = p.tasks.find(t => t.id === item.taskId);
    if (!task) return;
    p.onOpen(task);
  };
  /** One tap: a task with a first small action becomes the Next thing; otherwise ask for one. */
  const pickCandidate = (task: Task) => {
    if (task.nextAction.trim()) {
      p.onChoose(task.id, "now", task.nextAction.trim());
      return;
    }
    setPickId(task.id);
    setPickDo("");
  };
  const choose = (task: Task) => {
    const doAction = pickDo.trim() || task.nextAction.trim();
    if (!doAction) return;
    if (p.onChoose(task.id, "now", doAction)) {
      setPickId(null);
      setPickDo("");
      setPicking(false);
    }
  };
  const picker = pool.length === 0 ? (
    <p className="tp-meta">Nothing is waiting. Use + to add something.</p>
  ) : (
    <ul className="tp-pick">
      {(showAllPool ? pool : pool.slice(0, 6)).map(task => (
        <li key={task.id}>
          {pickId === task.id ? (
            <form
              className="tp-pick-form"
              onSubmit={event => {
                event.preventDefault();
                choose(task);
              }}
            >
              <span className="tp-title">
                {task.title} <PhotoCountMark task={task} />
              </span>
              <label className="tp-meta" htmlFor={`pick-do-${task.id}`}>First small action</label>
              <input
                id={`pick-do-${task.id}`}
                value={pickDo}
                maxLength={500}
                onChange={e => setPickDo(e.target.value)}
                placeholder="e.g. Open the laptop"
                autoFocus
              />
              <div className="tp-actions">
                <button type="submit" className="tp-btn" disabled={p.readOnly || !(pickDo.trim() || task.nextAction.trim())}>
                  Make it my Next thing
                </button>
                <button type="button" className="tp-btn" onClick={() => setPickId(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="tp-pick-item"
              disabled={p.readOnly}
              onClick={() => {
                setPickId(task.id);
                setPickDo(task.nextAction);
              }}
            >
              {task.title}
              <PhotoCountMark task={task} />
            </button>
          )}
        </li>
      ))}
      {!showAllPool && pool.length > 6 && (
        <li>
          <button type="button" className="tp-link" onClick={() => setShowAllPool(true)}>
            Show all {pool.length}
          </button>
        </li>
      )}
    </ul>
  );

  const signals = (row: TodayRow, withLeave = true) => {
    const list = hasListProgress(p.workspace, row.task.id);
    if (!(row.label || row.suggested || row.chips.length > 0 || row.brokenLink || row.faded || list || photosOf(row.task).length > 0 || (withLeave && row.leaveBy !== null))) return null;
    return (
      <span className="tp-signals">
        {withLeave && row.leaveBy !== null && <span className="tp-meta tp-leave">leave by {clockText(row.leaveBy)}</span>}
        <Chips chips={row.chips} />
        <ListProgressMark workspace={p.workspace} id={row.task.id} chipCount={row.chips.length} onOpenList={p.onOpenList} />
        <PhotoCountMark task={row.task} />
        {row.brokenLink && <Unlink size={16} className="tp-broken" role="img" aria-label="Missing its Goal Outcome or Imperative link" />}
        {row.faded && <CardDotsMark task={row.task} tasks={p.tasks} />}
        {(row.label || row.suggested) && (
          <span className="tp-meta">{[row.label, row.suggested ? "suggested · tap to confirm" : null].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    );
  };

  const nowCard = (now: NowRow) => {
    let progress: { at: number; end: number; likely: number } | null = null;
    if (now.mode === "block" && now.start !== null && now.end !== null) {
      const likely = Math.max(now.end, now.likelyEnd ?? now.end);
      const span = Math.max(1, likely - now.start);
      progress = {
        at: Math.min(100, Math.max(0, ((minute - now.start) / span) * 100)),
        end: ((now.end - now.start) / span) * 100,
        likely,
      };
    }
    const both = plan.now.length > 1;
    const meta =
      now.mode === "block" && now.start !== null && now.end !== null
        ? `${both ? "Booked now · " : ""}${clockText(now.start)} – ${clockText(now.end)}${now.likelyEnd !== null && Math.abs(now.likelyEnd - now.end) >= LATE_THRESHOLD_MINUTES ? ` · likely finish ${clockText(now.likelyEnd)}` : ""}${now.focusRunning ? " · focus running" : ""}`
        : `Your focus timer · ${now.focusRunning ? "running" : "paused"}`;
    return (
      <section key={`${now.mode}:${now.task.id}`} id={plan.now[0] === now && !list.current ? "today-now" : undefined} className={rowClass(now, "tp-now")} aria-label={now.mode === "block" ? "Now: booked" : "Now: your focus"}>
        {pie && now.mode === "block" && now.start !== null && now.end !== null && (
          <div className="ta-now-pie">
            <PieTimer left={(now.end - minute) / Math.max(1, now.end - now.start)} />
            <span>{now.end > minute ? `${minutesText(now.end - minute)} left` : "Time's up"}</span>
          </div>
        )}
        <button type="button" className="tp-now-title" onClick={() => p.onOpen(now.task)}>
          <span className="tp-title">{iconTitle(now.task)}</span>
          {now.brokenLink && <Unlink size={17} className="tp-broken" role="img" aria-label="Missing its Goal Outcome or Imperative link" />}
        </button>
        <p className="tp-meta">{meta}</p>
        {(now.chips.length > 0 || hasListProgress(p.workspace, now.task.id) || photosOf(now.task).length > 0) && (
          <span className="tp-signals">
            <Chips chips={now.chips} />
            <ListProgressMark workspace={p.workspace} id={now.task.id} chipCount={now.chips.length} onOpenList={p.onOpenList} />
            <PhotoCountMark task={now.task} />
          </span>
        )}
        <ListOffer workspace={p.workspace} taskId={now.task.id} readOnly={p.readOnly} onMutate={p.onMutate} />
        {progress && !pie && (
          <div className="tp-progress" role="img" aria-label={`Now ${clockText(minute)}; block ends ${clockText(now.end!)}`}>
            <div className="tp-track" />
            <div className="tp-fill" style={{ width: `${progress.at}%` }} />
            {progress.end < 100 && <div className="tp-likely" style={{ left: `${progress.end}%`, right: 0 }} />}
            <div className="tp-nowmark" style={{ left: `${progress.at}%` }} />
          </div>
        )}
        {progress && !pie && (
          <div className="tp-times">
            <span>{clockText(now.start!)}</span>
            <span className="tp-now-text">now {clockText(minute)}</span>
            <span>{clockText(progress.likely)}</span>
          </div>
        )}
        {blocked(now)}
        <div className="tp-now-actions">
          <button type="button" className="tp-big" disabled={p.readOnly} onClick={() => p.onDone(now.task.id)}>
            Done
          </button>
          {now.mode === "block" ? (
            <button type="button" className="tp-big tp-big--second" disabled={p.readOnly} onClick={() => p.onFinishedEarly(now.task)}>
              Finished early
            </button>
          ) : (
            <button type="button" className="tp-big tp-big--second" onClick={p.onOpenFocus}>
              Return to focus
            </button>
          )}
        </div>
      </section>
    );
  };

  const next = plan.next;
  /** Booked and running inside the block that's on: shown there, with its own buttons. */
  const inBlock = new Set(list.current?.tasks.map(t => t.taskId) ?? []);
  const rowOf = (id: string): TodayRow | undefined =>
    plan.now.find(r => r.task.id === id) ?? plan.agenda.flatMap(e => (e.kind === "item" ? [e.row] : [])).find(r => r.task.id === id);
  const runningParts = (id: string) => {
    const now = plan.now.find(r => r.task.id === id && r.mode === "block");
    if (!now) return null;
    return (
      <>
        {now.likelyEnd !== null && now.end !== null && Math.abs(now.likelyEnd - now.end) >= LATE_THRESHOLD_MINUTES && (
          <span className="tp-meta">Likely finish {clockText(now.likelyEnd)}</span>
        )}
        <ListOffer workspace={p.workspace} taskId={id} readOnly={p.readOnly} onMutate={p.onMutate} />
        {blocked(now)}
        <div className="tp-actions">
          {now.focusRunning && (
            <button type="button" className="tp-btn" onClick={p.onOpenFocus}>
              Return to focus
            </button>
          )}
          <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => p.onFinishedEarly(now.task)}>
            Finished early
          </button>
        </div>
      </>
    );
  };
  const nowCards = plan.now.filter(n => n.mode !== "block" || !inBlock.has(n.task.id)).map(nowCard);
  const attentionWords = [
    actItems.length ? `${actItems.length} to act on now` : "Nothing to act on",
    tidyTotal ? `${tidyTotal} to tidy up` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="tp">
      {p.drum?.(day, pickDay, setBlockId)}
      <DayListView
        workspace={p.workspace}
        tasks={p.tasks}
        list={list}
        day={day}
        today={clock.date}
        minute={minute}
        readOnly={p.readOnly}
        openBlock={blockId}
        onOpenBlock={setBlockId}
        onOpenTask={id => {
          const task = p.tasks.find(t => t.id === id);
          if (task) p.onOpen(task);
        }}
        onDone={id => p.onDone(id)}
        onAddAt={p.onAddAt}
        onMutate={p.onMutate}
        onUndoToast={p.onUndoToast}
        signals={id => {
          const row = rowOf(id);
          return row ? signals({ ...row, faded: false }) : null;
        }}
        running={runningParts}
        nowCards={nowCards}
        onToday={() => setPicked(null)}
        onMove={p.onMove}
        askingTaskId={p.askingTaskId}
        wrapped={wrapped}
      />
      {isToday && anyTime.length > 0 && (
        <>
          <SectionLabel title="Any time today · no set time" info={SECTION_INFO.anyTime} />
          <ul className="tp-anytime">
            {anyTime.map(row => (
              <li key={row.task.id} className={rowClass(row, "tp-anytime-row")}>
                <RowMain row={row} tasks={p.tasks} workspace={p.workspace} onOpenList={p.onOpenList} time="" onOpen={() => p.onOpen(row.task)} />
                <JobPhoto task={row.task} onOpen={() => p.onOpen(row.task)} />
                <JustFive taskId={row.task.id} title={row.task.title} />
                <DoneCircle done={false} title={row.task.title} disabled={p.readOnly} onDone={() => p.onDone(row.task.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
      {p.checkIn}
      {(p.workVisits ?? []).map(v => (
        <button key={v.siteId} type="button" className="tp-link tp-upkeep-next" onClick={() => p.onOpenVisit?.(v.siteId)}>
          {v.text} · Service card ›
        </button>
      ))}
      <details className="tp-fold">
        <summary>
          <span className="tp-fold-text">
            <span className="tp-fold-title">Needs attention</span>
            <span className="tp-meta">{attentionWords}</span>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </summary>
      {actItems.length > 0 ? (
        <section className="tp-act" aria-label="Today · things to act on now">
          <SectionLabel title="Today · things to act on now" info={SECTION_INFO.act} count={actItems.length} />
          <ul className="tp-act-list">
            {actItems.map(item => {
              const slip = item.kind === "slipped" ? plan.slipped.find(r => r.task.id === item.taskId) : undefined;
              if (item.contact) {
                const contact = item.contact;
                return (
                  <li key={item.key}>
                    <div className="tp-act-item tp-act-static">
                      <span className="tp-act-text">
                        <span className="tp-act-title">{item.title}</span>
                        <span className="tp-meta">{item.reason}</span>
                      </span>
                    </div>
                    <div className="tp-actions tp-act-slip">
                      <ContactActions
                        personId={contact.person.id}
                        personName={contact.person.name}
                        jobs={contact.offers.map(o => o.job)}
                        today={clock.date}
                        change={change}
                        readOnly={p.readOnly}
                        onBook={job => p.onBook?.(jobItem(job))}
                      />
                    </div>
                  </li>
                );
              }
              return (
                <li key={item.key}>
                  <button type="button" className="tp-act-item" onClick={() => openAct(item)}>
                    <span className="tp-act-text">
                      <span className="tp-act-title">{item.title}</span>
                      <span className="tp-meta">{item.reason}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  {!slip && item.taskId && (
                    <JustFive taskId={item.taskId} title={item.title} />
                  )}
                  {slip && (
                    <div className="tp-actions tp-act-slip">
                      <JustFive taskId={slip.task.id} title={slip.task.title} className="tp-btn" />
                      <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => keep(slip)}>
                        Keep going
                      </button>
                      <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => p.onMove(slip.task)}>
                        Move
                      </button>
                      <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => drop(slip.task)}>
                        Drop
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {(budget.used > 0 || budget.next) && (
            <p className="tp-meta tp-upkeep-line">
              Upkeep time today · {budget.used} of {minutesText(budget.budget)}
            </p>
          )}
          {budget.next && (
            <button type="button" className="tp-link tp-upkeep-next" onClick={p.onOpenUpkeep}>
              Next: {entryTitle(budget.next)} · {minutesText(budget.next.minutes)}
              {budget.waiting > 1 ? ` (+${budget.waiting - 1} more)` : ""} ›
            </button>
          )}
        </section>
      ) : (
        <p className="tp-quiet-line">Today · nothing to act on</p>
      )}
      {tidy.length > 0 ? (
        <section className="tp-tidy-rows" aria-label="Tidy-up">
          <SectionLabel title={`Tidy-up · ${tidyTotal} when you have a moment`} info={SECTION_INFO.tidy} />
          <div className="ov-rows ov-tidy">
            {tidy.map(row => (
              <button key={row.key} type="button" className="ov-row" onClick={row.onOpen}>
                <span className="ov-row-text">
                  <span className="ov-row-label">{row.label}</span>
                  <span className="ov-row-sub">{row.sub}</span>
                </span>
                <span className="ov-row-value">{row.count}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ) : (
        <p className="tp-quiet-line">Tidy-up · nothing waiting</p>
      )}
      {p.afterTidy}

      </details>

      <details className="tp-fold">
        <summary>
          <span className="tp-fold-text">
            <span className="tp-fold-title">Next thing</span>
            <span className="tp-meta">{next ? next.task.title : "Not chosen yet"}</span>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </summary>
      <SectionLabel title="Next thing · your choice" info={SECTION_INFO.next} />
      {next && !picking ? (
        <section className={rowClass(next)} aria-label="Next thing">
          <RowMain
            row={next}
            tasks={p.tasks}
            workspace={p.workspace}
            onOpenList={p.onOpenList}
            time={next.start !== null ? next.timeText : next.when ? next.when : next.timeText}
            onOpen={() => p.onOpen(next.task)}
          />
          <div className="tp-extra">
            {next.runningNow && <p className="tp-meta">Running now, above.</p>}
            <div className="tp-actions">
              {!next.runningNow && (
                <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => p.onStart(next.task)}>
                  Start
                </button>
              )}
              {!next.runningNow && <JustFive taskId={next.task.id} title={next.task.title} className="tp-btn" />}
              <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => setPicking(true)}>
                Change
              </button>
            </div>
          </div>
          {blocked(next)}
        </section>
      ) : (
        <section className="tp-row tp-now tp-empty" aria-label="Next thing">
          {picking ? (
            <>
              {picker}
              <button type="button" className="tp-link" onClick={() => setPicking(false)}>
                Cancel
              </button>
            </>
          ) : candidates.length > 0 ? (
            <div className="tp-candidates">
              <span className="tp-meta">You haven't chosen one. These fit now:</span>
              <ul className="tp-candidate-list">
                {candidates.map(c => (
                  <li key={c.task.id} className="tp-candidate">
                    <button type="button" className="tp-candidate-main" onClick={() => p.onOpen(c.task)}>
                      <span className="tp-title">{iconTitle(c.task)}</span>
                      <span className="tp-meta">{c.reason}</span>
                    </button>
                    {pickId === c.task.id ? (
                      <form
                        className="tp-pick-form"
                        onSubmit={event => {
                          event.preventDefault();
                          choose(c.task);
                        }}
                      >
                        <label className="tp-meta" htmlFor={`cand-do-${c.task.id}`}>First small action</label>
                        <input
                          id={`cand-do-${c.task.id}`}
                          value={pickDo}
                          maxLength={500}
                          onChange={e => setPickDo(e.target.value)}
                          placeholder="e.g. Open the laptop"
                          autoFocus
                        />
                        <div className="tp-actions">
                          <button type="submit" className="tp-btn" disabled={p.readOnly || !pickDo.trim()}>
                            Make it my Next thing
                          </button>
                          <button type="button" className="tp-btn" onClick={() => setPickId(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : bookId === c.task.id && p.onBookTask ? (
                      <BookTimePane
                        task={c.task}
                        workspace={p.workspace}
                        today={clock.date}
                        minute={minute}
                        readOnly={p.readOnly}
                        onBook={choice => {
                          const ok = p.onBookTask!(c.task.id, choice);
                          if (ok) setBookId(null);
                          return ok;
                        }}
                        onCancel={() => setBookId(null)}
                      />
                    ) : (
                      <div className="tp-actions">
                        <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => { setBookId(null); pickCandidate(c.task); }}>
                          Make it my Next thing
                        </button>
                        {p.onBookTask && (
                          <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => { setPickId(null); setBookId(c.task.id); }}>
                            Book a time
                          </button>
                        )}
                        <JustFive taskId={c.task.id} title={c.task.title} className="tp-btn" />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <button type="button" className="tp-link" disabled={p.readOnly} onClick={() => setPicking(true)}>
                Choose another…
              </button>
            </div>
          ) : (
            <div className="tp-next-empty">
              <span className="tp-meta">You haven't chosen one.</span>
              <button type="button" className="tp-btn" disabled={p.readOnly} onClick={() => setPicking(true)}>
                Choose…
              </button>
            </div>
          )}
        </section>
      )}

      {p.pool?.([
        ...(next ? [next.task.id] : []),
        ...candidates.map(c => c.task.id),
        ...actItems.flatMap(item => (item.taskId ? [item.taskId] : [])),
        // Any time today shows below: no task twice (Just the day lands there).
        ...plan.anyTime.map(row => row.task.id),
      ])}

      </details>

      {p.allWork}
    </div>
  );
}
