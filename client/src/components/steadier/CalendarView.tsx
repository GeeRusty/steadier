import { withIcon } from "../../domain/taskIcon";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { DragEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  GripHorizontal,
  Lock,
  Plus,
  Repeat,
  X,
} from "lucide-react";
import type { Project, Task, Workspace } from "../../domain/types";
import { updateTask } from "../../domain/engine";
import { estimateAnchorFinish } from "../../domain/anchorPlanning";
import {
  buildCalendar,
  countOverlappingTimedItems,
  dateRange,
  type CalendarItem,
} from "../../domain/calendarModel";
import {
  WEEKDAY_SHORT,
  adelaideClock,
  DEFAULT_PLANNING,
  formatCompactDuration,
  formatDuration,
  formatTime,
  minutesToTime,
  rescheduleOccurrenceSchedule,
  shiftDays,
  timeToMinutes,
  weekStart,
  weekdayOf,
} from "../../domain/time";
import {
  friendlyDate,
  parseQuickAdd,
} from "../../domain/quickParse";
import { timingShapeForTask } from "../../domain/timingShape";
import TimingShapeMark from "./TimingShapeMark";
import { boardRows, type BoardRow } from "../../domain/calendarBoard";
import { effectiveTaskRole } from "../../domain/linkCheck";
import type { UpkeepItem } from "../../domain/assets";
import {
  MONTH_SPANS,
  WEEKS_CHOICES,
  monthGridDates,
  monthName,
  monthsFor,
  persistMonthSpan,
  persistWeeks,
  readMonthSpan,
  readWeeks,
  setTaskDay,
  weeksTray,
  type MonthSpan,
  type WeeksCount,
} from "../../domain/calendarWeeks";
import { adelaideTimestamp } from "../../../../shared/time";
import WeeksView from "./CalendarWeeks";
import {
  LONG_PRESS_MS,
  PRESS_SLOP_PX,
  draggedSlot,
  edgeScrollStep,
  hourLabel,
} from "../../domain/calendarTouch";
import ThumbStrip, { pageScroller } from "./ThumbStrip";
import ZoneTray from "./ZoneTray";
import { blocksOf, type TrayReason } from "../../domain/blocks";
import {
  backToTray,
  placeFromTray,
  placedIn,
  setTrayReason,
  trayFor,
  trayZone,
  zoneBands,
  type TimedSpan,
} from "../../domain/zones";

const ZONES_KEY = "steadier.calendar.zones";
function readShowZones(): boolean {
  try {
    return window.localStorage.getItem(ZONES_KEY) !== "off";
  } catch {
    return true;
  }
}
function zoneEventId(): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `tray-${random}`;
}

/** Board view: time · title · status, like a departure board. */
function BoardView({ rows, onOpen }: { rows: BoardRow[]; onOpen: (taskId: string | null) => void }) {
  if (!rows.length) return <p className="tp-meta board-empty">Nothing booked on this day.</p>;
  return (
    <div className="board" role="table" aria-label="Bookings">
      <div className="board-row board-head" role="row">
        <span role="columnheader">Time</span>
        <span role="columnheader">Task</span>
        <span role="columnheader">Status</span>
      </div>
      {rows.map(row => (
        <button
          key={row.id}
          type="button"
          role="row"
          className={`board-row${row.green ? " board-green" : ""}${row.done ? " board-done" : ""}`}
          onClick={() => onOpen(row.taskId)}
        >
          <span role="cell" className="board-time">{row.timeText}</span>
          <span role="cell" className="board-title">{row.title}</span>
          <span role="cell" className="board-status">
            {row.status && <span className={`tp-chip${row.red ? " tp-chip--red" : ""}`}>{row.status}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
import { CALENDAR_GUIDE } from "./TodayCalendarMenuSheet";
import { isNativeVoiceDraftEvent } from "../../domain/nativeVoice";
import {
  TASK_AUTOSAVE_IDLE_MS,
  autosaveSyncAdvanced,
  buildCalendarDraftTask,
  canAutosaveCalendarDraft,
  isServerConfirmedAutosave,
  taskDraftChanged,
  type PendingTaskAutosave,
  type TaskAutosaveCloudState,
  type TaskAutosaveSaveResult,
} from "../../domain/taskAutosave";

type Mode = "day" | "3day" | "week" | "weeks" | "month" | "board";
const PX_PER_MIN = 0.9;
const SNAP = 15;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

interface Props {
  workspace: Workspace;
  tasks: Task[];
  projects: Project[];
  onMutate: (fn: (w: Workspace) => Workspace) => boolean;
  onAutoSave: (
    task: Task,
    baseline: Task | null,
    triggerWash?: boolean
  ) => TaskAutosaveSaveResult;
  autosaveCloud: TaskAutosaveCloudState;
  onOpenTask: (task: Task) => void;
  onOpenProject?: (projectId: string) => void;
  /** Weeks: upkeep from the tray, carried to a day (a draft for that day) or tapped (date null). */
  onPlanUpkeep?: (item: UpkeepItem, date: string | null) => void;
  /** Tap on empty time: open the one capture with When (and Block) filled in. */
  onCaptureAt?: (date: string, minute: number) => void;
  /** Marks only the current occurrence done (existing completion rules). */
  readOnly: boolean;
  initialMode?: Mode;
  onReadText?: (text: string) => void;
  onRegisterRead?: (reader: () => void) => void;
}

type Drag = {
  taskId: string;
  mode: "move" | "resize";
  pointerId: number;
  x: number;
  y: number;
  start: number;
  minutes: number;
  dayIndex: number;
  dMin: number;
  dDays: number;
  moved: boolean;
  /** Lifted by a long press (touch) or grabbed with a mouse. */
  lifted: boolean;
  /** The grid's scroll position when it lifted, so edge scrolling counts. */
  scroll0: number;
  /** Where the finger is now. */
  cx: number;
  cy: number;
};

/** A finger resting on an event, not yet a long press. */
type Press = {
  pointerId: number;
  x: number;
  y: number;
  timer: number;
  element: HTMLElement;
  /** A mouse lifts as soon as it moves (no long press); a finger waits for the buzz. */
  mouse: boolean;
  lift: () => void;
};

/** Weeks: flexible work (or upkeep from the tray) carried to a day. */
type WeeksDrag = {
  taskId?: string;
  upkeep?: UpkeepItem;
  title: string;
  from: string | null;
  over: string | null;
  pointerId: number;
  cx: number;
  cy: number;
};

/** Month: an event lifted by a long press, carried to another day. */
type MonthDrag = {
  taskId: string;
  title: string;
  from: string;
  over: string | null;
  start: number | null;
  pointerId: number;
  cx: number;
  cy: number;
  timeText: string;
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function snap(minutes: number): number {
  return Math.round(minutes / SNAP) * SNAP;
}

function monthTitle(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export default function CalendarView({
  workspace,
  tasks,
  projects,
  onMutate,
  onAutoSave,
  autosaveCloud,
  onOpenTask,
  onOpenProject,
  onPlanUpkeep,
  onCaptureAt,
  readOnly,
  initialMode,
  onReadText,
  onRegisterRead,
}: Props) {
  const [clock, setClock] = useState(() => adelaideClock());
  useEffect(() => {
    const id = window.setInterval(() => setClock(adelaideClock()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const today = clock.date;
  const narrow = typeof window !== "undefined" && window.innerWidth < 760;
  const [mode, setMode] = useState<Mode>(initialMode ?? (narrow ? "day" : "week"));
  const [anchor, setAnchor] = useState(today);
  const [draft, setDraft] = useState<{
    date: string;
    start: number | null;
    parseDate: string;
    parseMinutes: number;
    task: Task | null;
  } | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftSaveState, setDraftSaveState] = useState<
    "idle" | "saving" | "saved" | "not-saved"
  >("idle");
  const [draftSaveDetail, setDraftSaveDetail] = useState("");
  const draftBaselineRef = useRef<Task | null>(null);
  const draftTicketRef = useRef<PendingTaskAutosave | null>(null);
  const draftVoicePendingRef = useRef(false);
  const onAutoSaveRef = useRef(onAutoSave);
  onAutoSaveRef.current = onAutoSave;
  const [note, setNote] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [weeksCount, setWeeksCountState] = useState<WeeksCount>(() => readWeeks(narrow));
  const setWeeksCount = (n: WeeksCount) => {
    setWeeksCountState(n);
    persistWeeks(n);
  };
  const [monthSpan, setMonthSpanState] = useState<MonthSpan>(() => readMonthSpan());
  const setMonthSpan = (span: MonthSpan) => {
    setMonthSpanState(span);
    persistMonthSpan(span);
  };
  const [weeksDrag, setWeeksDragState] = useState<WeeksDrag | null>(null);
  const weeksDragRef = useRef<WeeksDrag | null>(null);
  const setWeeksDrag = (next: WeeksDrag | null) => {
    weeksDragRef.current = next;
    setWeeksDragState(next);
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Zones (2026-12-27): your blocks as faint bands, and the Day view's tray.
  const [showZones, setShowZonesState] = useState(readShowZones);
  const setShowZones = (on: boolean) => {
    setShowZonesState(on);
    try {
      window.localStorage.setItem(ZONES_KEY, on ? "on" : "off");
    } catch {
      // Not remembered on this device.
    }
  };
  const [trayOpen, setTrayOpen] = useState(false);
  const [lastBack, setLastBack] = useState<{ eventId: string; title: string; reason: TrayReason | null; before: Task } | null>(null);
  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);

  const dates = useMemo(() => {
    if (mode === "day" || mode === "board") return [anchor];
    if (mode === "3day") return dateRange(anchor, 3);
    if (mode === "week") return dateRange(weekStart(anchor), 7);
    if (mode === "weeks") return dateRange(weekStart(anchor), 7 * weeksCount);
    // Month: whole calendar months (this, this & next, or last & this) in day boxes.
    return Array.from(new Set(monthsFor(anchor, monthSpan).flatMap(monthGridDates))).sort();
  }, [mode, anchor, weeksCount, monthSpan]);
  const days = useMemo(
    () =>
      buildCalendar(tasks, projects, dates, today, {
        obligations: workspace.obligations ?? [],
        credentialRenewals: workspace.credentialRenewals ?? [],
        people: workspace.people ?? [],
      }),
    [tasks, projects, dates, today, workspace.obligations, workspace.credentialRenewals, workspace.people]
  );
  const dueTasks = useMemo(() => {
    if (mode === "month" || mode === "weeks") return [];
    const visibleDates = new Set(dates);
    return tasks
      .filter(task => task.state !== "done" && !!task.deadline && visibleDates.has(task.deadline))
      .sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""));
  }, [tasks, dates, mode]);
  const overlapDays =
    mode === "month"
      ? days.filter(day => day.date.startsWith(anchor.slice(0, 7)))
      : days;
  const overlapCount = overlapDays.reduce(
    (count, day) => count + countOverlappingTimedItems(day.timed),
    0
  );
  const draftParsedForButton = draft
    ? parseQuickAdd(draftText, draft.parseDate, draft.parseMinutes)
    : null;
  const draftCandidateForButton =
    draft && draftBaselineRef.current && draftParsedForButton
      ? buildCalendarDraftTask(draftBaselineRef.current, draftParsedForButton, {
          date: draft.date,
          start: draft.start,
        })
      : null;
  const draftMatchesSavedTask = Boolean(
    draftBaselineRef.current &&
      draftCandidateForButton &&
      !taskDraftChanged(draftCandidateForButton, draftBaselineRef.current)
  );
  const taskById = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  const planning = workspace.planning ?? DEFAULT_PLANNING;
  const activeImperatives = (workspace.imperatives ?? []).filter(
    imperative => imperative.status === "active"
  );
  function freeCapacityForDay(day: (typeof days)[number]): number {
    const dayStart = timeToMinutes(planning.dayStart);
    const dayEnd = timeToMinutes(planning.dayEnd);
    if (day.allDay.some(item => item.fixed)) return 0;
    let occupiedUntil =
      day.date === today ? Math.max(dayStart, clock.minutes) : dayStart;
    for (const item of day.timed) {
      if (!item.fixed || item.kind === "deadline") continue;
      const task = item.taskId ? taskById.get(item.taskId) : undefined;
      const estimate = task ? estimateAnchorFinish(task, tasks) : null;
      const plannedEnd = (item.start ?? 0) + (item.minutes ?? 0);
      const likelyEnd =
        estimate?.overrunRatio !== null && estimate?.overrunRatio !== undefined
          ? Math.max(
              plannedEnd,
              Math.ceil((item.start ?? 0) + (item.minutes ?? 0) * estimate.overrunRatio)
            )
          : plannedEnd;
      occupiedUntil = Math.max(
        occupiedUntil,
        likelyEnd
      );
    }
    return Math.max(0, dayEnd - occupiedUntil);
  }

  function dayFreeBlock(day: (typeof days)[number]) {
    const dayStart = timeToMinutes(planning.dayStart);
    const dayEnd = timeToMinutes(planning.dayEnd);
    if (day.allDay.some(item => item.fixed)) return null;
    const anchors = day.timed
      .filter(item => item.fixed && item.kind !== "deadline")
      .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
    const last = anchors[anchors.length - 1];
    if (!last) {
      return {
        start: dayStart,
        minutes: Math.max(0, dayEnd - dayStart),
        label: `Free · ${formatCompactDuration(Math.max(0, dayEnd - dayStart))}`,
        detail: "No booked anchors are on the clock today.",
      };
    }
    const task = last.taskId ? taskById.get(last.taskId) : undefined;
    const estimate = task ? estimateAnchorFinish(task, tasks) : null;
    const plannedEnd = (last.start ?? 0) + (last.minutes ?? 0);
    const likelyEnd = Math.max(dayStart, estimate?.likelyEnd ?? plannedEnd);
    const minutes = Math.max(0, dayEnd - likelyEnd);
    const history = estimate
      ? estimate.samples >= 3
        ? `using ${estimate.samples} of your completed anchor samples`
        : `${estimate.samples}/3 owner-history samples so far`
      : "using its scheduled end";
    return {
      start: likelyEnd,
      minutes,
      label: `Free · ${formatCompactDuration(minutes)}`,
      detail: `Free after ${last.title}'s ${estimate?.samples && estimate.samples >= 3 ? "likely" : "scheduled"} finish, ${history}.`,
    };
  }

  const allTimed = days.flatMap(d => [...d.timed, ...d.flexible]);

  // Zones: faint bands in Day and 3d; the tray in Day.
  const blockStore = blocksOf(workspace);
  const zonesOn = (mode === "day" || mode === "3day" || mode === "week") && blockStore.blocks.length > 0;
  const spansOf = (date: string): TimedSpan[] =>
    (days.find(d => d.date === date)?.timed ?? [])
      .filter(i => i.kind !== "deadline" && i.start != null && i.minutes != null)
      .map(i => ({ start: i.start!, minutes: i.minutes! }));
  const anchorBands = mode === "day" && blockStore.blocks.length ? zoneBands(blockStore, anchor, spansOf(anchor)) : [];
  const trayBand = trayZone(anchorBands, anchor === today ? clock.minutes : null);
  const trayTasks = trayBand ? trayFor(tasks, trayBand.block.block.id, anchor) : [];
  const trayPlaced = trayBand ? placedIn(tasks, trayBand.block, anchor) : [];

  function placeTask(task: Task) {
    if (!trayBand) return;
    const from = anchor === today ? clock.minutes : trayBand.block.start;
    const at = adelaideTimestamp();
    const name = trayBand.block.block.name;
    // Around what's already placed too, so two don't land on the same spot.
    const taken = (days.find(d => d.date === anchor)?.flexible ?? []).filter(i => !i.done && i.taskId !== task.id).map(i => ({ start: i.start!, minutes: i.minutes! }));
    const next = placeFromTray(workspace, task.id, trayBand.block, anchor, [...spansOf(anchor), ...taken], from, at);
    if (!next) {
      setNote(`No free spot left in ${name} for ${task.title}. Drag something, or place it another day.`);
      return;
    }
    const before = task;
    const placed = next.tasks.find(t => t.id === task.id)!;
    const ok = onMutate(w => ({ ...w, tasks: w.tasks.map(t => (t.id === task.id ? placed : t)) }));
    if (ok === false) {
      setNote("Not saved. Check sync and try again.");
      return;
    }
    toast(`${task.title}: ${formatTime(placed.schedule.time!)} in ${name}`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          onMutate(w => ({ ...w, tasks: w.tasks.map(t => (t.id === before.id ? before : t)) }));
        },
      },
    });
  }

  function sendBack(task: Task) {
    const eventId = zoneEventId();
    const ok = onMutate(w => backToTray(w, task.id, anchor, adelaideTimestamp(), eventId));
    if (ok === false) {
      setNote("Not saved. Check sync and try again.");
      return;
    }
    setLastBack({ eventId, title: task.title, reason: null, before: task });
  }

  function chooseReason(reason: TrayReason) {
    if (!lastBack) return;
    if (onMutate(w => setTrayReason(w, lastBack.eventId, reason)) !== false)
      setLastBack({ ...lastBack, reason: lastBack.reason === reason ? null : reason });
  }

  function undoBack() {
    if (!lastBack) return;
    const { before, eventId } = lastBack;
    onMutate(w => {
      const store = blocksOf(w);
      return {
        ...w,
        tasks: w.tasks.map(t => (t.id === before.id ? before : t)),
        blocks: { ...store, trayEvents: (store.trayEvents ?? []).filter(e => e.id !== eventId) },
      };
    });
    setLastBack(null);
  }
  const dayStartHour = Math.floor(timeToMinutes(planning.dayStart) / 60);
  // Day runs midnight to midnight; the thumb strip reaches every hour (2026-11-30).
  const startHour = mode === "day"
    ? 0
    : Math.min(6, ...allTimed.map(i => Math.floor(i.start! / 60)));
  const endHour = mode === "day"
    ? 24
    : Math.max(23, ...allTimed.map(i => Math.ceil((i.start! + i.minutes!) / 60)));
  const pxPerMinute = mode === "day" ? 50 / 60 : PX_PER_MIN;
  const hours = Array.from(
    { length: endHour - startHour + 1 },
    (_, i) => startHour + i
  );
  // Every hour row is the same height; the last label sits on its own line.
  const height = (endHour - startHour + (mode === "day" ? 0 : 1)) * 60 * pxPerMinute + (mode === "day" ? 20 : 0);

  useEffect(() => {
    if (mode === "month" || !scrollRef.current) return;
    if (mode === "day") {
      // Open at now (an hour back) today, else at the start of the planned day.
      const target = anchor === today ? Math.max(0, clock.minutes - 60) : dayStartHour * 60;
      scrollRef.current.scrollTop = target * pxPerMinute;
      return;
    }
    const target = dates.includes(today)
      ? Math.max(startHour * 60, clock.minutes - 90)
      : 7 * 60;
    scrollRef.current.scrollTop = (target - startHour * 60) * pxPerMinute;
    // Only when the visible range changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dates[0]]);

  // Day: the scroll box ends above the bottom bar, so 23:00 and 24:00 are
  // reachable whatever sits above the calendar (a banner, say).
  useEffect(() => {
    if (mode !== "day") return;
    const fit = () => {
      const el = scrollRef.current;
      if (!el) return;
      const bar = document.querySelector<HTMLElement>(".mobile-bottom");
      const barTop = bar && bar.offsetHeight > 0 ? bar.getBoundingClientRect().top : window.innerHeight;
      const top = el.getBoundingClientRect().top + (document.scrollingElement?.scrollTop ?? 0);
      const tray = document.querySelector<HTMLElement>(".zone-tray");
      const room = Math.floor(barTop - top - 12 - (tray ? tray.offsetHeight + 8 : 0));
      el.style.height = room >= 220 ? `${room}px` : "";
      el.style.maxHeight = room >= 220 ? "none" : "";
    };
    fit();
    window.addEventListener("resize", fit);
    const later = window.setTimeout(fit, 300);
    return () => {
      window.removeEventListener("resize", fit);
      window.clearTimeout(later);
      const el = scrollRef.current;
      if (el) {
        el.style.height = "";
        el.style.maxHeight = "";
      }
    };
  }, [mode, dates[0], trayOpen, lastBack?.eventId]);

  function step(direction: -1 | 1) {
    if (mode === "day" || mode === "board") setAnchor(shiftDays(anchor, direction));
    else if (mode === "3day") setAnchor(shiftDays(anchor, 3 * direction));
    else if (mode === "week" || mode === "weeks") setAnchor(shiftDays(anchor, 7 * direction));
    else {
      const [y, m] = anchor.split("-").map(Number);
      const next = new Date(Date.UTC(y, m - 1 + direction, 1, 12));
      setAnchor(next.toISOString().slice(0, 10));
    }
  }

  function schedule(
    task: Task,
    date: string,
    start: number | null,
    minutes?: number,
    verb = "Planned"
  ) {
    if (readOnly || task.schedule.fixed !== true) return false;
    const time =
      start === null
        ? null
        : minutesToTime(Math.max(0, Math.min(24 * 60 - SNAP, start)));
    const label = `${friendlyDate(date, today)}${time ? ` ${formatTime(time)}` : ""}`;
    const movedExistingSlot =
      Boolean(
        task.schedule.date || task.schedule.time || task.schedule.flexibleWindow
      ) &&
      (task.schedule.date !== date ||
        task.schedule.time !== time ||
        Boolean(task.schedule.flexibleWindow));
    const auditVerb = movedExistingSlot ? "Rescheduled" : verb;
    const ok = onMutate(w => ({
      ...w,
      tasks: w.tasks.map(t =>
        t.id === task.id
          ? updateTask(
              t,
              {
                schedule: {
                  ...rescheduleOccurrenceSchedule(
                    t.schedule,
                    { date, time },
                    t.deadline ?? t.startDate
                  ),
                  minutes: minutes ?? t.schedule.minutes,
                  missedHandled: null,
                },
              },
              `${auditVerb} for ${label}.`
            )
          : t
      ),
    }));
    setNote(
      ok
        ? `${task.title}: ${label}`
        : "That change was not saved. Check sync and try again."
    );
    return ok !== false;
  }

  /** After a long-press move: "Moved to 5:00 pm" with Undo (2026-11-30). */
  function moveWithUndo(task: Task, date: string, start: number | null, minutes: number | undefined, verb: "Moved" | "Resized") {
    const before = task.schedule;
    if (!schedule(task, date, start, minutes, verb)) return;
    const where = start === null ? friendlyDate(date, today) : `${date === task.schedule.date ? "" : `${friendlyDate(date, today)} `}${formatTime(minutesToTime(start))}`;
    toast(verb === "Resized" ? `${task.title}: now ${formatDuration(minutes ?? 0)}` : `Moved to ${where}`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          const ok = onMutate(w => ({
            ...w,
            tasks: w.tasks.map(t =>
              t.id === task.id ? updateTask(t, { schedule: before }, "Undid the move.") : t
            ),
          }));
          setNote(ok === false ? "The undo was not saved. Check sync and try again." : `${task.title}: put back.`);
        },
      },
    });
  }

  function minuteFromEvent(clientY: number, column: HTMLElement): number {
    const rect = column.getBoundingClientRect();
    return (
      Math.floor(((clientY - rect.top) / pxPerMinute + startHour * 60) / SNAP) *
      SNAP
    );
  }

  function onColumnClick(
    date: string,
    event: React.MouseEvent<HTMLDivElement>
  ) {
    if (readOnly || event.target !== event.currentTarget) return;
    if (onCaptureAt) {
      onCaptureAt(date, minuteFromEvent(event.clientY, event.currentTarget));
      return;
    }
    if (
      draft &&
      draftText.trim() &&
      draftSaveState !== "saved" &&
      !window.confirm(
        "Replace this Calendar draft? Any text not marked Saved will remain unsaved."
      )
    )
      return;
    const start = minuteFromEvent(event.clientY, event.currentTarget);
    draftBaselineRef.current = null;
    draftTicketRef.current = null;
    draftVoicePendingRef.current = false;
    setDraft({
      date,
      start,
      parseDate: today,
      parseMinutes: clock.minutes,
      task: null,
    });
    setDraftText("");
    setDraftSaveState("idle");
    setDraftSaveDetail("");
    setNote("");
  }

  function onDrop(
    date: string,
    event: DragEvent<HTMLDivElement>,
    timed: boolean
  ) {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/steadier-task");
    const task = taskById.get(id);
    if (!task) return;
    schedule(
      task,
      date,
      timed ? minuteFromEvent(event.clientY, event.currentTarget) : null
    );
  }

  function commitCalendarDraft(
    task: Task,
    baseline: Task | null,
    triggerWash = true
  ): boolean {
    const result = onAutoSaveRef.current(task, baseline, triggerWash);
    if (!result.accepted) {
      setDraftSaveState("not-saved");
      setDraftSaveDetail(result.message);
      setNote(result.message);
      return false;
    }
    draftBaselineRef.current = result.task;
    draftTicketRef.current = result.ticket;
    draftVoicePendingRef.current = false;
    setDraft(current => (current ? { ...current, task: result.task } : current));
    setDraftSaveState(result.serverPending ? "saving" : "saved");
    setDraftSaveDetail(
      result.serverPending
        ? "Waiting for Steadier to confirm this save."
        : autosaveCloud.active &&
            autosaveCloud.status === "synced" &&
            !autosaveCloud.pending
          ? "Saved to Steadier."
          : "Saved on this device; no shared server is connected."
    );
    setNote("");
    return true;
  }

  function addDraft() {
    if (!draft || !draftText.trim()) return;
    const parsed = parseQuickAdd(
      draftText,
      draft.parseDate,
      draft.parseMinutes
    );
    if (!canAutosaveCalendarDraft(parsed.title, Boolean(parsed.flexibleWindow))) {
      if (parsed.flexibleWindow) {
        const message =
          "Flexible work stays untimed. Add it from Capture, not the Calendar time grid.";
        setNote(message);
        setDraftSaveState("not-saved");
        setDraftSaveDetail(message);
      } else {
        setNote("Enter a meaningful task title before saving this Calendar draft.");
      }
      return;
    }
    const baseline = draftBaselineRef.current;
    const candidate = buildCalendarDraftTask(baseline, parsed, {
      date: draft.date,
      start: draft.start,
    });
    if (!candidate) return;
    if (baseline && !taskDraftChanged(candidate, baseline)) {
      onOpenTask(baseline);
      return;
    }
    commitCalendarDraft(candidate, baseline, !draftVoicePendingRef.current);
  }

  function flushCalendarDraft() {
    if (!draft || !draftText.trim() || draftVoicePendingRef.current || readOnly)
      return;
    const parsed = parseQuickAdd(
      draftText,
      draft.parseDate,
      draft.parseMinutes
    );
    if (!canAutosaveCalendarDraft(parsed.title, Boolean(parsed.flexibleWindow)))
      return;
    const baseline = draftBaselineRef.current;
    const candidate = buildCalendarDraftTask(baseline, parsed, {
      date: draft.date,
      start: draft.start,
    });
    if (!candidate || (baseline && !taskDraftChanged(candidate, baseline)))
      return;
    commitCalendarDraft(candidate, baseline, true);
  }

  useEffect(() => {
    if (!draft) return;
    if (readOnly) {
      setDraftSaveState("not-saved");
      setDraftSaveDetail(
        "This workspace is read-only or still recovering. The Calendar draft has not been saved."
      );
      return;
    }
    if (draftVoicePendingRef.current) {
      setDraftSaveState("not-saved");
      setDraftSaveDetail(
        "Voice text is an editable draft. Review it, then tap Add anchor; it will not autosave."
      );
      return;
    }
    const parsed = parseQuickAdd(
      draftText,
      draft.parseDate,
      draft.parseMinutes
    );
    if (!canAutosaveCalendarDraft(parsed.title, Boolean(parsed.flexibleWindow))) {
      if (parsed.flexibleWindow) {
        const message =
          "Flexible work stays untimed. Add it from Capture, not the Calendar time grid.";
        setNote(message);
        setDraftSaveState("not-saved");
        setDraftSaveDetail(message);
      } else if (draftBaselineRef.current) {
        setDraftSaveState("not-saved");
        setDraftSaveDetail(
          "A meaningful non-empty title is required. The previous saved task is unchanged."
        );
      } else {
        setDraftSaveState("idle");
        setDraftSaveDetail("");
      }
      return;
    }
    const baseline = draftBaselineRef.current;
    const candidate = buildCalendarDraftTask(baseline, parsed, {
      date: draft.date,
      start: draft.start,
    });
    if (!candidate || (baseline && !taskDraftChanged(candidate, baseline)))
      return;
    setDraftSaveState("saving");
    setDraftSaveDetail("Waiting for the 800 ms pause before saving.");
    const timeout = window.setTimeout(() => {
      commitCalendarDraft(candidate, baseline, true);
    }, TASK_AUTOSAVE_IDLE_MS);
    return () => window.clearTimeout(timeout);
  }, [draft, draftText, readOnly]);

  useEffect(() => {
    const ticket = draftTicketRef.current;
    if (!ticket) return;
    if (autosaveCloud.status === "conflict") {
      setDraftSaveState("not-saved");
      setDraftSaveDetail(
        "Sync conflict. This Calendar draft is preserved; resolve the conflict before retrying."
      );
      return;
    }
    if (autosaveCloud.status === "offline" || autosaveCloud.status === "error") {
      setDraftSaveState("not-saved");
      setDraftSaveDetail(
        "Not saved to the server yet. Your Calendar draft is preserved; check sync and retry."
      );
      return;
    }
    const currentTask = tasks.find(item => item.id === ticket.task.id);
    if (isServerConfirmedAutosave(ticket, autosaveCloud, currentTask)) {
      draftTicketRef.current = null;
      setDraftSaveState("saved");
      setDraftSaveDetail("Saved to Steadier.");
      return;
    }
    if (autosaveSyncAdvanced(ticket, autosaveCloud)) {
      draftTicketRef.current = null;
      setDraftSaveState("not-saved");
      setDraftSaveDetail(
        "The server has a different task version. Your Calendar draft is preserved and was not overwritten."
      );
    }
  }, [
    autosaveCloud.lastSyncedAt,
    autosaveCloud.pending,
    autosaveCloud.revision,
    autosaveCloud.status,
    tasks,
  ]);

  // ---- Moving events (2026-11-30) ------------------------------------------
  // A swipe always scrolls. On a phone an event lifts only after a long
  // press (with a short buzz); a mouse can drag straight away. Moves snap to
  // 15 minutes; near the top or bottom edge the grid scrolls; dropping on the
  // Moving bar cancels; a drop gives "Moved to …" with Undo.
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const pressRef = useRef<Press | null>(null);
  const suppressClickRef = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const movingBarRef = useRef<HTMLDivElement>(null);
  const [monthDrag, setMonthDrag] = useState<MonthDrag | null>(null);
  const monthDragRef = useRef<MonthDrag | null>(null);
  monthDragRef.current = monthDrag;

  function swallowNextClick() {
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 450);
  }
  function buzz() {
    try {
      navigator.vibrate?.(25);
    } catch {
      /* no vibration on this device */
    }
  }
  function clearPress() {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  }
  function overMovingBar(x: number, y: number): boolean {
    const bar = movingBarRef.current?.getBoundingClientRect();
    return Boolean(bar && x >= bar.left && x <= bar.right && y >= bar.top && y <= bar.bottom);
  }
  /** A press that might become a long press; moving first means scrolling. */
  function startPress(event: ReactPointerEvent, onLift: () => void) {
    clearPress();
    const element = event.currentTarget as HTMLElement;
    if (event.pointerType === "mouse") {
      if (event.button !== 0) return;
      // No text selection while dragging with a mouse.
      event.preventDefault();
      pressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer: 0, element, mouse: true, lift: onLift };
      return;
    }
    const timer = window.setTimeout(() => {
      const press = pressRef.current;
      if (!press) return;
      pressRef.current = null;
      buzz();
      try {
        press.element.setPointerCapture(press.pointerId);
      } catch {
        /* the finger has already gone */
      }
      onLift();
    }, LONG_PRESS_MS);
    pressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer, element, mouse: false, lift: onLift };
  }
  /** True while a press is waiting and the finger has not strayed. */
  function pressMoved(event: ReactPointerEvent): boolean {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId) return false;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRESS_SLOP_PX) {
      clearPress();
      if (!press.mouse) return true;
      // A mouse drag starts here; the caller carries on with this move.
      try {
        press.element.setPointerCapture(press.pointerId);
      } catch {
        /* the button is already up */
      }
      press.lift();
      return false;
    }
    return false;
  }

  function beginDrag(
    event: ReactPointerEvent,
    item: CalendarItem,
    dayIndex: number,
    kind: Drag["mode"]
  ) {
    if (readOnly || item.kind !== "slot" || item.done) return;
    event.stopPropagation();
    const base: Drag = {
      taskId: item.taskId!,
      mode: kind,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: item.start!,
      minutes: item.minutes!,
      dayIndex,
      dMin: 0,
      dDays: 0,
      moved: false,
      lifted: true,
      scroll0: scrollRef.current?.scrollTop ?? 0,
      cx: event.clientX,
      cy: event.clientY,
    };
    if (event.pointerType === "mouse") {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      setDrag(base);
      return;
    }
    startPress(event, () => setDrag({ ...base, scroll0: scrollRef.current?.scrollTop ?? 0 }));
  }
  /** Where the lifted event is now, from the finger and any edge scrolling. */
  function placeDrag(current: Drag, cx: number, cy: number): Drag {
    const scrolled = (scrollRef.current?.scrollTop ?? current.scroll0) - current.scroll0;
    const dy = cy - current.y + scrolled;
    const dx = cx - current.x;
    const grid = gridRef.current;
    const colWidth = grid ? grid.getBoundingClientRect().width / dates.length : 1;
    const moved = current.moved || Math.abs(dy) > 6 || Math.abs(dx) > 6;
    const landed = draggedSlot({ start: current.start, minutes: current.minutes }, current.mode, dy, pxPerMinute);
    return {
      ...current,
      cx,
      cy,
      moved,
      dMin: current.mode === "move" ? landed.start - current.start : landed.minutes - current.minutes,
      dDays:
        current.mode === "move"
          ? Math.max(-current.dayIndex, Math.min(dates.length - 1 - current.dayIndex, Math.round(dx / colWidth)))
          : 0,
    };
  }
  function moveDrag(event: ReactPointerEvent) {
    if (pressMoved(event)) return;
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    setDrag(placeDrag(current, event.clientX, event.clientY));
  }
  function endDrag(event: ReactPointerEvent) {
    const press = pressRef.current;
    if (press && press.pointerId === event.pointerId) {
      // Let go before the long press: a tap, which opens the event.
      clearPress();
      return;
    }
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    setDrag(null);
    const task = taskById.get(current.taskId);
    if (!task) return;
    if (current.moved || event.pointerType !== "mouse") swallowNextClick();
    if (!current.moved) return;
    if (overMovingBar(event.clientX, event.clientY)) {
      setNote(`${task.title}: not moved.`);
      return;
    }
    if (current.mode === "move") {
      moveWithUndo(task, dates[current.dayIndex + current.dDays], current.start + current.dMin, undefined, "Moved");
    } else {
      moveWithUndo(task, dates[current.dayIndex], current.start, Math.max(SNAP, current.minutes + current.dMin), "Resized");
    }
  }
  function cancelDrag() {
    clearPress();
    if (dragRef.current) swallowNextClick();
    setDrag(null);
    setMonthDrag(null);
    setWeeksDrag(null);
  }

  // Month: long press an event, carry it to another day, let go.
  function beginMonthDrag(event: ReactPointerEvent, item: CalendarItem) {
    if (readOnly || item.kind !== "slot" || item.done || !item.taskId) return;
    const task = taskById.get(item.taskId);
    if (!task || task.schedule.fixed !== true) return;
    const lift: MonthDrag = {
      taskId: item.taskId,
      title: item.title,
      from: item.date,
      over: item.date,
      start: item.start ?? null,
      pointerId: event.pointerId,
      cx: event.clientX,
      cy: event.clientY,
      timeText: item.start !== undefined ? formatTime(minutesToTime(item.start)) : "",
    };
    startPress(event, () => setMonthDrag(lift));
  }
  function moveMonthDrag(event: ReactPointerEvent) {
    if (pressMoved(event)) return;
    const current = monthDragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const cell = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-date]");
    setMonthDrag({ ...current, cx: event.clientX, cy: event.clientY, over: cell?.dataset.date ?? null });
  }
  function endMonthDrag(event: ReactPointerEvent) {
    const press = pressRef.current;
    if (press && press.pointerId === event.pointerId) {
      clearPress();
      return;
    }
    const current = monthDragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    setMonthDrag(null);
    swallowNextClick();
    const task = taskById.get(current.taskId);
    if (!task || !current.over || current.over === current.from) return;
    if (overMovingBar(event.clientX, event.clientY)) return;
    moveWithUndo(task, current.over, current.start, undefined, "Moved");
  }

  /** Weeks: give a flexible task a day, with Undo. */
  function dayWithUndo(task: Task, date: string) {
    if (readOnly || task.schedule.fixed) return;
    const before = task.schedule;
    const verb = task.schedule.date ? "Moved" : "Planned";
    const ok = onMutate(w => ({
      ...w,
      tasks: w.tasks.map(t => (t.id === task.id ? setTaskDay(t, date, adelaideTimestamp(), verb) : t)),
    }));
    if (ok === false) {
      setNote("That change was not saved. Check sync and try again.");
      return;
    }
    setNote(`${task.title}: ${friendlyDate(date, today)}`);
    toast(`${verb === "Moved" ? "Moved" : "Planned"} for ${friendlyDate(date, today)}`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          const undone = onMutate(w => ({
            ...w,
            tasks: w.tasks.map(t => (t.id === task.id ? updateTask(t, { schedule: before }, "Undid the move.") : t)),
          }));
          setNote(undone === false ? "The undo was not saved. Check sync and try again." : `${task.title}: put back.`);
        },
      },
    });
  }
  function beginWeeksDrag(event: ReactPointerEvent, lift: Omit<WeeksDrag, "pointerId" | "cx" | "cy" | "over">) {
    if (readOnly) return;
    if (lift.taskId) {
      const task = taskById.get(lift.taskId);
      if (!task || task.schedule.fixed || task.state === "done") return;
    } else if (!lift.upkeep || !onPlanUpkeep) {
      return;
    }
    const full: WeeksDrag = { ...lift, over: lift.from, pointerId: event.pointerId, cx: event.clientX, cy: event.clientY };
    startPress(event, () => setWeeksDrag(full));
  }
  function moveWeeksDrag(event: ReactPointerEvent) {
    if (pressMoved(event)) return;
    const current = weeksDragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-date]");
    setWeeksDrag({ ...current, cx: event.clientX, cy: event.clientY, over: cell?.dataset.date ?? null });
  }
  function endWeeksDrag(event: ReactPointerEvent) {
    const press = pressRef.current;
    if (press && press.pointerId === event.pointerId) {
      clearPress();
      return;
    }
    const current = weeksDragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    setWeeksDrag(null);
    swallowNextClick();
    if (!current.over || current.over === current.from) return;
    if (overMovingBar(event.clientX, event.clientY)) return;
    if (current.taskId) {
      const task = taskById.get(current.taskId);
      if (task) dayWithUndo(task, current.over);
    } else if (current.upkeep) {
      onPlanUpkeep?.(current.upkeep, current.over);
    }
  }

  const lifted = Boolean(drag?.lifted) || monthDrag !== null || weeksDrag !== null;
  const liftedRef = useRef(false);
  liftedRef.current = lifted;

  // Once an event is lifted, the finger moves it instead of scrolling. The
  // listener is there from the start (not passive), so the phone asks first.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const hold = (event: TouchEvent) => {
      if (liftedRef.current && event.cancelable) event.preventDefault();
    };
    section.addEventListener("touchmove", hold, { passive: false });
    return () => section.removeEventListener("touchmove", hold);
  }, []);
  useEffect(() => clearPress, []);

  // Edge auto-scroll while lifted.
  useEffect(() => {
    if (!lifted) return;
    let frame = 0;
    const tick = () => {
      const timeline = dragRef.current;
      const month = monthDragRef.current ?? weeksDragRef.current;
      if (timeline && scrollRef.current) {
        const box = scrollRef.current.getBoundingClientRect();
        const stepPx = edgeScrollStep(timeline.cy, box.top, box.bottom);
        if (stepPx) {
          scrollRef.current.scrollTop += stepPx;
          const next = placeDrag(timeline, timeline.cx, timeline.cy);
          dragRef.current = next;
          setDrag(next);
        }
      } else if (month) {
        const page = pageScroller(sectionRef.current);
        const top = page === document.scrollingElement ? 0 : page.getBoundingClientRect().top;
        const bottom = page === document.scrollingElement ? window.innerHeight : page.getBoundingClientRect().bottom;
        const stepPx = edgeScrollStep(month.cy, top + 64, bottom);
        if (stepPx) page.scrollTop += stepPx;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
    // placeDrag reads the latest refs; restart only when lifting starts or stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifted]);

  const liftedTask = drag?.lifted ? taskById.get(drag.taskId) : monthDrag ? taskById.get(monthDrag.taskId) : undefined;
  const liftedTitle = liftedTask?.title ?? weeksDrag?.title;

  const timelineLabel = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return "";
    const minutes = startHour * 60 + el.scrollTop / pxPerMinute;
    return mode === "day" ? minutesToTime(Math.floor(minutes / 60) * 60) : hourLabel(minutes);
  }, [startHour, pxPerMinute, mode]);
  const pageContentRef = useRef<HTMLDivElement>(null);
  const pageLabel = useCallback(() => {
    const box = pageContentRef.current;
    if (!box) return "";
    const page = pageScroller(box);
    const top = (page === document.scrollingElement ? 0 : page.getBoundingClientRect().top) + 8;
    if (mode === "month") {
      const cells = Array.from(box.querySelectorAll<HTMLElement>("[data-date]"));
      const first = cells.find(cell => cell.getBoundingClientRect().bottom > top);
      const date = first?.dataset.date;
      return date ? `${Number(date.slice(8))} ${MONTH_SHORT[Number(date.slice(5, 7)) - 1]}` : "";
    }
    const rows = Array.from(box.querySelectorAll<HTMLElement>(".board-row:not(.board-head) .board-time"));
    return rows.find(row => row.getBoundingClientRect().bottom > top)?.textContent ?? "";
  }, [mode]);
  const timelineTarget = useCallback(() => scrollRef.current, []);
  const pageContent = useCallback(() => pageContentRef.current, []);
  const [gridStrip, setGridStrip] = useState(false);

  const title =
    mode === "month"
      ? monthSpan === "this"
        ? monthName(anchor.slice(0, 7))
        : monthsFor(anchor, monthSpan).map(m => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`).join(" – ")
      : dates.length === 1
        ? `${friendlyDate(dates[0], today)} · ${dates[0].split("-").reverse().join("/")}`
        : `${friendlyDate(dates[0], today)} – ${friendlyDate(dates[dates.length - 1], today)}`;
  const toolbarDate = mode === "day" || mode === "board"
    ? new Intl.DateTimeFormat("en-AU", {
        timeZone: "Australia/Adelaide",
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date(`${anchor}T12:00:00Z`)).replace(",", "")
    : title;

  function calendarReadText(): string {
    const visible = days.map(day => {
      const anchors = day.timed.filter(item => item.fixed && item.kind !== "deadline");
      const free = mode === "day" ? dayFreeBlock(day) : null;
      const points = day.dateMarkers
        .filter(
          item =>
            item.kind === "deadline" ||
            item.kind === "planned-date" ||
            item.kind === "window"
        )
        .map(item => `${item.label}: ${item.title}`);
      return `${friendlyDate(day.date, today)}: ${anchors.length
        ? anchors.map(item => `${item.title} at ${formatTime(minutesToTime(item.start ?? 0))}`).join(", ")
        : "no booked anchors"}${free ? `. ${free.label}. ${free.detail}` : ""}${points.length ? `. Date markers, not booked: ${points.join(", ")}` : ""}.`;
    });
    return `${CALENDAR_GUIDE} ${title}. ${visible.join(" ")}`;
  }

  useEffect(() => {
    onRegisterRead?.(() => onReadText?.(calendarReadText()));
  }, [onRegisterRead, onReadText, mode, title, days, tasks, planning, taskById]);

  function timeRangeLabel(item: CalendarItem): string {
    const start = item.start ?? 0;
    if (item.kind === "deadline")
      return `Hard deadline at ${mode === "day" ? minutesToTime(start) : formatTime(minutesToTime(start))}`;
    const minutes = item.minutes ?? 0;
    const end = start + minutes;
    if (mode === "day")
      return `${minutesToTime(start)}–${minutesToTime(end % (24 * 60))} · booked`;
    const endTime = formatTime(minutesToTime(end % (24 * 60)));
    return `${formatTime(minutesToTime(start))}–${endTime}${end >= 24 * 60 ? " +1 day" : ""} · ${formatDuration(minutes)}`;
  }

  /** The event as it would land if let go now. */
  function liftedItem(item: CalendarItem, current: Drag): CalendarItem {
    if (!current.moved) return item;
    return current.mode === "move"
      ? { ...item, start: item.start! + current.dMin }
      : { ...item, minutes: Math.max(SNAP, item.minutes! + current.dMin) };
  }
  /** "11:30 am – 11:45 am · was 10:15 am – 10:30 am" for the Moving bar. */
  function movingLine(current: Drag): string {
    const fmt = (start: number, minutes: number) =>
      `${formatTime(minutesToTime(start))} – ${formatTime(minutesToTime((start + minutes) % (24 * 60)))}`;
    const now = liftedItem({ start: current.start, minutes: current.minutes } as CalendarItem, current);
    const day = current.dDays ? `${friendlyDate(dates[current.dayIndex + current.dDays], today)} ` : "";
    return `${day}${fmt(now.start!, now.minutes!)} · was ${fmt(current.start, current.minutes)}`;
  }

  /** Where an event sits before it was lifted (the faint outline left behind). */
  /** How much of the day's width it gets: a booking and a flexible task at the same time sit side by side. */
  function shareOf(item: CalendarItem): number {
    const day = days.find(d => d.date === item.date);
    const others = (item.kind === "flexible" ? day?.timed.filter(i => i.kind !== "deadline") : day?.flexible) ?? [];
    const meets = others.some(o => o.start! < item.start! + item.minutes! && item.start! < o.start! + (o.minutes ?? 0));
    return !meets ? 100 : item.kind === "flexible" ? 42 : 58;
  }

  function restingStyle(item: CalendarItem) {
    const lanes = item.lanes ?? 1;
    const lane = item.lane ?? 0;
    return {
      top: (item.start! - startHour * 60) * pxPerMinute,
      height: Math.max(18, item.minutes! * pxPerMinute - 2),
      left: `calc(${(lane / lanes) * shareOf(item)}% + ${mode === "day" ? 8 : 2}px)`,
      width: `calc(${shareOf(item) / lanes}% - ${mode === "day" ? 8 : 4}px)`,
    } as const;
  }

  function blockStyle(item: CalendarItem) {
    let start = item.start!;
    let minutes = item.minutes!;
    let shiftCols = 0;
    if (
      drag &&
      drag.taskId === item.taskId &&
      item.kind === "slot" &&
      drag.moved &&
      drag.lifted
    ) {
      if (drag.mode === "move") {
        start = Math.max(0, start + drag.dMin);
        shiftCols = drag.dDays;
      } else minutes = Math.max(SNAP, minutes + drag.dMin);
    }
    const lanes = item.lanes ?? 1;
    const lane = item.lane ?? 0;
    return {
      top: (start - startHour * 60) * pxPerMinute,
      height: Math.max(18, minutes * pxPerMinute - 2),
      left: `calc(${(lane / lanes) * shareOf(item)}% + ${mode === "day" ? 8 : 2}px + ${shiftCols * 100}%)`,
      width: `calc(${shareOf(item) / lanes}% - ${mode === "day" ? 8 : 4}px)`,
      zIndex: drag?.taskId === item.taskId ? 5 : 2,
    } as const;
  }

  function openItem(item: CalendarItem) {
    const task = item.taskId ? taskById.get(item.taskId) : undefined;
    if (task) onOpenTask(task);
    else if (item.projectId) onOpenProject?.(item.projectId);
  }

  return (
    <section
      ref={sectionRef}
      className={`calendar-view${mode === "day" ? " v2-calendar-day" : ""}${lifted ? " calendar-lifted" : ""}`}
      aria-label="Calendar"
      onClickCapture={event => {
        // The click a long press or drop leaves behind opens nothing.
        if (!suppressClickRef.current) return;
        suppressClickRef.current = false;
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      {lifted && liftedTitle && (
        <div ref={movingBarRef} className="calendar-moving-bar" role="status">
          <div>
            <strong>Moving {liftedTitle}</strong>
            {drag?.lifted && drag.moved && <span className="calendar-moving-time">{movingLine(drag)}</span>}
            {monthDrag && monthDrag.over && monthDrag.over !== monthDrag.from && (
              <span className="calendar-moving-time">
                {friendlyDate(monthDrag.over, today)}{monthDrag.timeText ? ` ${monthDrag.timeText}` : ""} · was {friendlyDate(monthDrag.from, today)}
              </span>
            )}
            {weeksDrag && weeksDrag.over && weeksDrag.over !== weeksDrag.from && (
              <span className="calendar-moving-time">
                {friendlyDate(weeksDrag.over, today)}{weeksDrag.from ? ` · was ${friendlyDate(weeksDrag.from, today)}` : ""}
              </span>
            )}
            <span>
              {monthDrag || weeksDrag
                ? "Carry it to a day, then let go. Let go here to cancel."
                : "Drag it to a new time, then let go. Let go here to cancel."}
            </span>
          </div>
          <button type="button" className="calendar-moving-cancel" onClick={cancelDrag}>
            Cancel
          </button>
        </div>
      )}
      <div className="calendar-toolbar v2-calendar-toolbar" aria-label={`Calendar controls for ${title}`}>
        <div className="calendar-controls v2-calendar-controls">
          <button
            className="icon-button"
            onClick={() => step(-1)}
            aria-label="Previous date range"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="button secondary small-button v2-calendar-today"
            onClick={() => setAnchor(today)}
          >
            Today
          </button>
          <button
            className="icon-button"
            onClick={() => step(1)}
            aria-label="Next date range"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <span className="v2-calendar-current-date" aria-live="polite">{toolbarDate}</span>
        <div className="segmented v2-calendar-segmented" role="group" aria-label="Calendar range">
            {(["day", "3day", "week", "weeks", "month", "board"] as Mode[]).map(m => (
              <button
                key={m}
                className={mode === m ? "on" : ""}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {m === "day"
                  ? "Day"
                  : m === "3day"
                    ? "3d"
                    : m === "week"
                      ? "Week"
                      : m === "weeks"
                        ? "Weeks"
                      : m === "month"
                        ? "Month"
                        : "Board"}
              </button>
            ))}
        </div>
        {zonesOn && (
          <button
            type="button"
            className={`zone-toggle${showZones ? " on" : ""}`}
            aria-pressed={showZones}
            onClick={() => setShowZones(!showZones)}
            title="Show your blocks behind the day"
          >
            Blocks
          </button>
        )}
      </div>
      {mode !== "month" && mode !== "board" && dueTasks.length > 0 && (
        <div className="v2-calendar-due-row" aria-label="Hard deadlines">
          <span className="v2-calendar-due-label">DUE</span>
          <div className="v2-calendar-due-chips">
            {dueTasks.map(task => (
              <button
                key={task.id}
                type="button"
                className="v2-calendar-due-chip"
                onClick={() => onOpenTask(task)}
                aria-label={`Hard deadline: ${task.title}, ${friendlyDate(task.deadline!, today)}`}
              >
                {mode === "day" ? `( ${task.title} )` : `( ${WEEKDAY_SHORT[weekdayOf(task.deadline!)]} · ${task.title} )`}
              </button>
            ))}
          </div>
        </div>
      )}
      {(note || overlapCount > 0) && (
        <p className="small muted calendar-note" role="status">
          {note && <span>{note}</span>}
          {overlapCount > 0 && (
            <span className="calendar-overlap-summary">
              {overlapCount} overlap{overlapCount === 1 ? "" : "s"} in view
            </span>
          )}
        </p>
      )}
      {draft && (
        <form
          className="calendar-draft"
          onSubmit={e => {
            e.preventDefault();
            addDraft();
          }}
        >
          <span className="small">
            New booked anchor on {friendlyDate(draft.date, today)}
            {draft.start !== null
              ? ` at ${formatTime(minutesToTime(draft.start))}`
              : ""}
          </span>
          <input
            autoFocus
            value={draftText}
            onChange={e => setDraftText(e.target.value)}
            onBlur={flushCalendarDraft}
            onInputCapture={event => {
              if (!isNativeVoiceDraftEvent(event.nativeEvent)) return;
              draftVoicePendingRef.current = true;
              setDraftSaveState("not-saved");
              setDraftSaveDetail(
                "Native voice text is an editable draft. Review it, then tap Add anchor to save; it will not autosave."
              );
            }}
            placeholder="What? (you can add “for 45 min”, “every Tue”, “remind me 10 min before”)"
            aria-label="New task title"
            maxLength={300}
          />
          <button
            className="button primary"
            onMouseDown={event => event.preventDefault()}
            disabled={
              readOnly ||
              !draftText.trim() ||
              !canAutosaveCalendarDraft(
                draftParsedForButton?.title ?? "",
                Boolean(draftParsedForButton?.flexibleWindow)
              )
            }
          >
            {draftMatchesSavedTask ? (
              <>
                <Check size={15} /> Open task
              </>
            ) : draftBaselineRef.current ? (
              <>
                <Check size={15} /> Save changes
              </>
            ) : (
              <>
                <Plus size={15} /> Add anchor
              </>
            )}
          </button>
          {draftSaveState !== "idle" && (
            <div
              className={`task-autosave-status calendar-autosave-status is-${draftSaveState}`}
              role="status"
              aria-live="polite"
            >
              <strong>
                {draftSaveState === "saving"
                  ? "Saving…"
                  : draftSaveState === "saved"
                    ? "Saved"
                    : "Not saved"}
              </strong>
              {draftSaveDetail && <span>{draftSaveDetail}</span>}
            </div>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Cancel"
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              if (
                draftText.trim() &&
                draftSaveState !== "saved" &&
                !window.confirm(
                  "Close this Calendar draft? Anything not confirmed by Steadier will remain unsaved."
                )
              )
                return;
              draftBaselineRef.current = null;
              draftTicketRef.current = null;
              draftVoicePendingRef.current = false;
              setDraft(null);
              setDraftText("");
              setDraftSaveState("idle");
              setDraftSaveDetail("");
            }}
          >
            <X size={16} />
          </button>
        </form>
      )}

      {mode === "board" || mode === "month" || mode === "weeks" ? (
        <div className="calendar-page-row">
          <div className="calendar-page-content" ref={pageContentRef}>
      {mode === "board" ? (
        <BoardView
          rows={boardRows(days[0], tasks, workspace, today, clock.minutes)}
          onOpen={taskId => {
            const task = taskId ? taskById.get(taskId) : undefined;
            if (task) onOpenTask(task);
          }}
        />
      ) : mode === "weeks" ? (
        <WeeksView
          blocks={[{ key: "weeks", title: null, month: null, days }]}
          rows={weeksCount}
          controls={
            <div className="weeks-count" role="group" aria-label="Weeks to show">
              {WEEKS_CHOICES.map(n => (
                <button key={n} type="button" className={weeksCount === n ? "on" : ""} aria-pressed={weeksCount === n} onClick={() => setWeeksCount(n)}>
                  {n}
                </button>
              ))}
            </div>
          }
          today={today}
          workspace={workspace}
          taskById={taskById}
          tray={weeksTray(workspace, today, tasks)}
          readOnly={readOnly}
          drag={weeksDrag}
          onOpenDay={date => {
            setAnchor(date);
            setMode("day");
          }}
          onOpenTask={taskId => {
            const task = taskById.get(taskId);
            if (task) onOpenTask(task);
          }}
          onOpenProject={projectId => onOpenProject?.(projectId)}
          onOpenUpkeep={item => onPlanUpkeep?.(item, null)}
          onPressStart={beginWeeksDrag}
          onPressMove={moveWeeksDrag}
          onPressEnd={endWeeksDrag}
          onPressCancel={cancelDrag}
        />
      ) : mode === "month" ? (
        <WeeksView
          blocks={monthsFor(anchor, monthSpan).map(month => {
            const inGrid = new Set(monthGridDates(month));
            return { key: month, title: monthSpan === "this" ? null : monthName(month), month, days: days.filter(day => inGrid.has(day.date)) };
          })}
          rows={(() => {
            const perMonth = Math.max(...monthsFor(anchor, monthSpan).map(m => monthGridDates(m).length / 7));
            return monthSpan !== "this" && narrow ? perMonth * 2 : perMonth;
          })()}
          sideBySide={monthSpan !== "this"}
          controls={
            <div className="weeks-count" role="group" aria-label="Months to show">
              {MONTH_SPANS.map(choice => (
                <button key={choice.span} type="button" className={monthSpan === choice.span ? "on" : ""} aria-pressed={monthSpan === choice.span} onClick={() => setMonthSpan(choice.span)}>
                  {choice.label}
                </button>
              ))}
            </div>
          }
          today={today}
          workspace={workspace}
          taskById={taskById}
          tray={weeksTray(workspace, today, tasks)}
          readOnly={readOnly}
          drag={weeksDrag}
          onOpenDay={date => {
            setAnchor(date);
            setMode("day");
          }}
          onOpenTask={taskId => {
            const task = taskById.get(taskId);
            if (task) onOpenTask(task);
          }}
          onOpenProject={projectId => onOpenProject?.(projectId)}
          onOpenUpkeep={item => onPlanUpkeep?.(item, null)}
          onPressStart={beginWeeksDrag}
          onPressMove={moveWeeksDrag}
          onPressEnd={endWeeksDrag}
          onPressCancel={cancelDrag}
        />
      ) : null}
          </div>
          <ThumbStrip
            kind="page"
            content={pageContent}
            label={pageLabel}
            ariaLabel={mode === "month" ? "Scroll the month" : "Scroll the board"}
            watch={`${mode}:${dates[0]}:${days.length}`}
          />
        </div>
      ) : (
        <div className={`timeline-wrap${mode === "day" ? " v2-day-grid-wrap" : ""}${gridStrip ? " has-thumb-strip" : ""}`}>
          <div
            className={`timeline-head${mode === "day" ? " v2-day-grid-head" : ""}`}
            style={{
              gridTemplateColumns: `${mode === "day" ? 52 : 52}px repeat(${dates.length}, minmax(0, 1fr))`,
            }}
          >
            <span />
            {days.map(day => (
              <div
                key={day.date}
                className={`timeline-day-head${day.date === today ? " today" : ""}`}
                onDragOver={e => e.preventDefault()}
                onDrop={e => onDrop(day.date, e, false)}
              >
                <button
                  className="text-button day-head-button"
                  onClick={e => {
                    e.stopPropagation();
                    setAnchor(day.date);
                    setMode("day");
                  }}
                >
                  {WEEKDAY_SHORT[weekdayOf(day.date)]}{" "}
                  {Number(day.date.slice(8))}
                </button>
                {mode === "week" && (
                  <span className="week-capacity">
                    {formatCompactDuration(freeCapacityForDay(day))} free
                  </span>
                )}
                <div className="allday-list">
                  {day.dateMarkers
                    .filter(item => mode !== "day" || item.kind !== "deadline")
                    // Drawn at its time below.
                    .filter(item => item.kind !== "planned-date" || !day.flexible.some(f => f.taskId === item.taskId))
                    .map(item => (
                    <button
                      type="button"
                      className={`allday-item calendar-date-marker kind-${item.kind}${
                        item.kind === "window"
                          ? ` window-chip${item.date === item.windowStart || item.windowCarried ? " window-first" : ""}${item.date === item.windowEnd || item.windowCarried ? " window-last" : ""}${item.windowProjected ? " window-projected" : ""}${item.overdue ? " window-closed" : ""}`
                          : ""
                      }`}
                      onClick={event => {
                        event.stopPropagation();
                        openItem(item);
                      }}
                      title={`${item.label}: ${item.title}`}
                      aria-label={
                        item.kind === "window"
                          ? `${item.label}: ${item.title}; flexible window from ${item.windowStart} to ${item.windowEnd}, no set time${item.overdue ? ", window has closed" : ", still open"}`
                          : `${item.label}: ${item.title}; date marker, not booked time`
                      }
                    >
                      <span className="calendar-date-marker-label">{item.label}</span>
                      <span>{item.title}</span>
                    </button>
                  ))}
                  {day.allDay.map(item => {
                    const sourceTask = item.taskId
                      ? taskById.get(item.taskId)
                      : undefined;
                    return (
                      <button
                        key={item.id}
                        className={`allday-item kind-${item.kind}${item.done ? " done" : ""}${item.overdue && item.kind !== "deadline" && item.kind !== "project-deadline" ? " overdue" : ""}`}
                        onClick={e => {
                          e.stopPropagation();
                          openItem(item);
                        }}
                        title={item.label}
                        aria-label={
                          sourceTask
                            ? `${item.title}, timing shape ${timingShapeForTask(sourceTask, clock).label}. ${timingShapeForTask(sourceTask, clock).reason}`
                            : undefined
                        }
                      >
                        {item.kind === "deadline" ? (
                          <Flag size={11} />
                        ) : null}
                        {item.kind === "projected" ? (
                          <Repeat size={11} />
                        ) : null}
                        {item.kind === "deadline" && item.label
                          ? `${item.label}: `
                          : ""}
                        {sourceTask && (
                          <TimingShapeMark task={sourceTask} />
                        )}{" "}
                        {item.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="timeline-scroll-row">
          <div className={`timeline-scroll${mode === "day" ? " v2-day-scroll" : ""}`} ref={scrollRef}>
            <div
              className={`timeline-body${mode === "day" ? " v2-day-grid-body" : ""}`}
              style={{
                gridTemplateColumns: `${mode === "day" ? 52 : 52}px repeat(${dates.length}, minmax(0, 1fr))`,
                height,
              }}
            >
              <div className="hour-labels">
                {hours.map(h => (
                  <span
                    key={h}
                    style={{
                      top: (h - startHour) * 60 * pxPerMinute,
                    }}
                  >
                    {mode === "day" ? (h === 24 ? "24:00" : minutesToTime(h * 60)) : formatTime(minutesToTime(h * 60))}
                  </span>
                ))}
              </div>
              <div
                className="timeline-columns"
                ref={gridRef}
                style={{
                  gridColumn: `2 / span ${dates.length}`,
                  gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))`,
                }}
              >
                {days.map((day, dayIndex) => (
                  <div
                    key={day.date}
                    className={`timeline-column${day.date === today ? " today" : ""}${mode === "day" ? " v2-day-column" : ""}`}
                    style={{ height }}
                    onClick={e => onColumnClick(day.date, e)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => onDrop(day.date, e, true)}
                    aria-label={`${friendlyDate(day.date, today)} timeline`}
                  >
                    {zonesOn && showZones && zoneBands(blockStore, day.date, spansOf(day.date)).map(band => {
                      const from = Math.max(band.block.start, startHour * 60);
                      const top = (from - startHour * 60) * pxPerMinute;
                      const h = (Math.min(band.block.end, endHour * 60) - from) * pxPerMinute;
                      if (h <= 0) return null;
                      return (
                        <div
                          key={band.block.block.id}
                          className={`zone-band bk-c-${band.block.block.colour}`}
                          style={{ top, height: h }}
                          aria-hidden="true"
                        >
                          <span className="zone-band-label">
                            {withIcon(band.block.block.icon, band.block.block.name)}
                            {mode === "day" ? ` · ${formatCompactDuration(band.freeMinutes)} free` : ""}
                          </span>
                        </div>
                      );
                    })}
                    {hours.map(h => (
                      <span
                        key={h}
                        className="hour-line"
                        style={{
                          top: (h - startHour) * 60 * pxPerMinute,
                        }}
                        aria-hidden
                      />
                    ))}
                    {mode === "day" && day.date === anchor && (() => {
                      const free = dayFreeBlock(day);
                      if (!free || free.minutes * pxPerMinute <= 12) return null;
                      return (
                        <div
                          className="v2-free-block"
                          style={{
                            top: (free.start - startHour * 60) * pxPerMinute + 6,
                            height: free.minutes * pxPerMinute - 12,
                          }}
                          title={free.detail}
                          aria-label={`${free.label}. ${free.detail}`}
                          role="note"
                        >
                          <span>{free.label}</span>
                        </div>
                      );
                    })()}
                    {day.date === today && (mode !== "day" || (clock.minutes >= startHour * 60 && clock.minutes <= endHour * 60)) && (
                      <span
                        className={`now-line${mode === "day" ? " v2-now-line" : ""}`}
                        style={{
                          top: (clock.minutes - startHour * 60) * pxPerMinute,
                        }}
                        aria-label="Now"
                      >{mode === "day" && <i aria-hidden="true" />}</span>
                    )}
                    {day.flexible.map(item => {
                      const task = item.taskId ? taskById.get(item.taskId) : undefined;
                      const end = item.start! + item.minutes!;
                      const share = shareOf(item);
                      const lanes = item.lanes ?? 1;
                      const times = `${formatTime(minutesToTime(item.start!))}–${formatTime(minutesToTime(end % (24 * 60)))}`;
                      const tall = item.minutes! * pxPerMinute;
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className={`time-block kind-flexible${item.done ? " done" : ""}${mode === "3day" ? (tall < 46 ? " title-only" : "") : mode !== "day" || tall >= 64 ? "" : tall >= 46 ? " snug" : " one-line"}${task && effectiveTaskRole(task, workspace) === "direction" ? " imp" : ""}`}
                          style={{
                            ...restingStyle(item),
                            left: `calc(${100 - share + ((item.lane ?? 0) / lanes) * share}% + ${mode === "day" ? 8 : 2}px)`,
                            width: `calc(${share / lanes}% - ${mode === "day" ? 8 : 4}px)`,
                          }}
                          aria-label={`${item.title}, ${times}, flexible, not booked${item.repeating ? ", repeats" : ""}`}
                          onClick={e => {
                            e.stopPropagation();
                            openItem(item);
                          }}
                        >
                          <span className="block-title">{item.title}</span>
                          {mode !== "week" && (tall >= 46 || share === 100) && (
                            <span className="block-time">
                              {/* A short one: its place on the clock says the time. */}
                              <span className="block-time-label">{tall >= 46 ? `${times} · flexible` : "flexible"}</span>
                              {item.repeating && <Repeat size={12} aria-label="repeats" />}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {day.timed.map(item => {
                      const sourceTask = item.taskId
                        ? tasks.find(task => task.id === item.taskId)
                        : undefined;
                      if (item.kind === "deadline") {
                        const deadlineTime = mode === "day"
                          ? minutesToTime(item.start ?? 0)
                          : formatTime(minutesToTime(item.start ?? 0));
                        return (
                          <div
                            key={item.id}
                            className="calendar-deadline-point"
                            style={blockStyle(item)}
                            role="button"
                            tabIndex={0}
                            aria-label={`${item.title}, hard deadline point at ${deadlineTime}`}
                            title={`${item.title}, hard deadline at ${deadlineTime}`}
                            onClick={event => {
                              event.stopPropagation();
                              openItem(item);
                            }}
                            onKeyDown={event => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                openItem(item);
                              }
                            }}
                          >
                            <span className="calendar-deadline-pin" aria-hidden="true" />
                            <span className="calendar-deadline-text">
                              {deadlineTime} · Hard deadline · {item.title}
                            </span>
                          </div>
                        );
                      }
                      const shapeLabel = sourceTask
                        ? `, timing ${timingShapeForTask(sourceTask, clock).label.toLowerCase()}`
                        : "";
                      const isLifted = Boolean(drag?.lifted && drag.taskId === item.taskId && item.kind === "slot");
                      // Day view: tighter padding when two lines only just fit, one line when they can't. 3 days: the title alone when short.
                      const tall = ((isLifted && drag ? liftedItem(item, drag) : item).minutes ?? 0) * pxPerMinute;
                      const fit = mode === "3day"
                        ? tall < 46 ? " title-only" : ""
                        : mode !== "day" || tall >= 64 ? "" : tall >= 46 ? " snug" : " one-line";
                      return (
                        <Fragment key={item.id}>
                        {isLifted && drag?.moved && (
                          <div className="time-block-ghost" style={restingStyle(item)} aria-hidden="true" />
                        )}
                        <div
                          className={`time-block${fit}${isLifted ? " lifted" : ""} kind-${item.kind}${item.done ? " done" : ""}${item.fixed ? " fixed" : ""}${item.overdue ? " overdue" : ""}${(item.lanes ?? 1) > 1 ? " overlap" : ""}${sourceTask && effectiveTaskRole(sourceTask, workspace) === "direction" ? " imp" : ""}`}
                          style={blockStyle(item)}
                          role="button"
                          tabIndex={0}
                          aria-label={`${item.title}, ${timeRangeLabel(item)}${(item.lanes ?? 1) > 1 ? ", overlaps another timed block" : ""}${shapeLabel}${item.kind === "projected" ? ", upcoming repeat" : ""}`}
                          title={`${item.title}, ${timeRangeLabel(item)}`}
                          onPointerDown={e =>
                            beginDrag(e, item, dayIndex, "move")
                          }
                          onPointerMove={moveDrag}
                          onPointerUp={endDrag}
                          onPointerCancel={cancelDrag}
                          onContextMenu={e => {
                            if (item.kind === "slot" && !readOnly) e.preventDefault();
                          }}
                          onClick={e => {
                            e.stopPropagation();
                            openItem(item);
                          }}
                          onKeyDown={e => {
                            if (e.key === "Enter") openItem(item);
                          }}
                        >
                          <span className="block-title">{item.title}</span>
                          {mode !== "week" && (
                            <span className="block-time">
                              <span className="block-time-label">{timeRangeLabel(isLifted && drag ? liftedItem(item, drag) : item)}</span>
                              {item.repeating && <Repeat size={12} aria-label="repeats" />}
                              {(item.lanes ?? 1) > 1 && (
                                <span className="block-overlap-indicator" title="Overlaps another timed block">
                                  overlaps
                                </span>
                              )}
                              {sourceTask && <TimingShapeMark task={sourceTask} noGreen />}
                            </span>
                          )}
                          {item.kind === "slot" && !item.done && !readOnly && (
                            <span
                              className="resize-handle"
                              aria-hidden
                              onPointerDown={e =>
                                beginDrag(e, item, dayIndex, "resize")
                              }
                              onPointerMove={e => {
                                e.stopPropagation();
                                moveDrag(e);
                              }}
                              onPointerUp={e => {
                                e.stopPropagation();
                                endDrag(e);
                              }}
                            >
                              <GripHorizontal size={12} />
                            </span>
                          )}
                        </div>
                        </Fragment>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <ThumbStrip
            kind="box"
            target={timelineTarget}
            label={timelineLabel}
            ariaLabel={mode === "day" ? "Scroll the day" : mode === "3day" ? "Scroll the 3 days" : "Scroll the week"}
            watch={`${mode}:${dates[0]}:${height}`}
            onShownChange={setGridStrip}
          />
          </div>
          {mode === "day" && trayBand && (
            <ZoneTray
              band={trayBand}
              toPlace={trayTasks}
              placed={trayPlaced}
              open={trayOpen}
              readOnly={Boolean(readOnly)}
              lastBack={lastBack}
              onToggle={() => setTrayOpen(o => !o)}
              onPlace={placeTask}
              onBack={sendBack}
              onReason={chooseReason}
              onUndoBack={undoBack}
              onOpenTask={onOpenTask}
            />
          )}
        </div>
      )}

    </section>
  );
}
