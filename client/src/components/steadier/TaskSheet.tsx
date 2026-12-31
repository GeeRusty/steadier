import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  ChevronDown,
  Compass,
  FolderClosed,
  GripVertical,
  MapPin,
  MoreVertical,
  Paperclip,
  Repeat,
  Timer,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import LinkRow from "./LinkRow";
import type { Task, Workspace } from "../../domain/types";
import { CATCH_ALL_LABEL } from "../../domain/compass";
import { pillarBoard, traceOf, traceStopText, type Trace } from "../../domain/pillarBoard";
import { childrenOf, parentOf, subtaskProgress } from "../../domain/subtasks";
import { effectiveTaskRole } from "../../domain/linkCheck";
import { placeChoices, placeLabel, setCardTitle, setFirstStep, setPlace, type CardPlace } from "../../domain/taskCard";
import { placesOf, placeWhenOf, setTaskPlace, setTaskPlaceWhen, type PlaceWhen } from "../../domain/places";
import { describeRepeat } from "../../domain/time";
import { blocksOf } from "../../domain/blocks";
import { setTaskZone, zoneChoices } from "../../domain/zones";
import { repeatRuleOf } from "../../domain/engine";
import {
  REMINDER_CHOICES,
  addStep,
  clashText,
  hasReminder,
  moveItem,
  overdueClash,
  quickDays,
  reminderSummary,
  setSheetWhen,
  setSteps,
  skipLabel,
  toggleImperative,
  toggleReminder,
  whenLine,
} from "../../domain/taskSheet";
import { adelaideTimestamp } from "../../../../shared/time";
import type { CardChange } from "./TaskCard";
import { setTaskIcon } from "../../domain/taskIcon";
import { setTaskQuiet } from "../../domain/timeAids";
import { IconPicker, JustFive } from "./TimeAids";

type Tool = "icon" | "reminder" | "place" | "zone" | "photo" | "compass" | "home";

export interface TaskSheetProps {
  task: Task;
  workspace: Workspace;
  today: string;
  minute: number;
  readOnly?: boolean;
  /** Open with the When choices showing (Today's "Move it"). */
  openWhen?: boolean;
  onClose: () => void;
  /** Save one change to this task. False when it was not saved. */
  onApply: (change: CardChange) => boolean;
  onDone: (id: string) => boolean | void;
  onReopen: (id: string) => boolean | void;
  onCompleteSubtask: (id: string) => boolean | void;
  onOpenTask: (task: Task) => void;
  onReorderSubtasks: (parentId: string, orderedIds: string[]) => boolean;
  onConfirmSuggestion: (id: string, expectedParentId: string) => boolean | void;
  onDismissSuggestion: (id: string, expectedParentId: string) => boolean | void;
  onConfirmAll: (parentId: string) => boolean | void;
  onRead?: (text: string) => void;
  canUndo: boolean;
  onUndo: () => void;
  onAllSettings: () => void;
  onDelete: (id: string) => boolean;
  /** Skip only this occurrence of a repeating task. */
  onSkipThis?: (id: string) => boolean;
  /** The photos block (shown under Photo). */
  photos?: ReactNode;
  /** The Lists block (attached lists). */
  lists?: ReactNode;
  /** Open Pillars & Goals (from the trace, when the project has no home there yet). */
  onOpenBoard?: () => void;
}

/** The trace stays open or shut for the rest of the visit. */
let traceOpenMemory = false;

const stamp = () => adelaideTimestamp();

/** Drag a row by its handle (or use the arrow keys on it) to reorder. */
function useReorder(count: number, onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const targetFor = (y: number) => {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
    let to = rows.length - 1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    return Math.max(0, to);
  };
  const handle = (index: number, label: string, disabled: boolean) => ({
    type: "button" as const,
    className: "ts-grip",
    disabled,
    "aria-label": `Move ${label} (drag, or use the arrow keys)`,
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({ from: index, to: index });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag) return;
      const to = targetFor(e.clientY);
      if (to !== drag.to) setDrag({ ...drag, to });
    },
    onPointerUp: () => {
      if (drag && drag.to !== drag.from) onMove(drag.from, drag.to);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (disabled) return;
      if (e.key === "ArrowUp" && index > 0) {
        e.preventDefault();
        onMove(index, index - 1);
      } else if (e.key === "ArrowDown" && index < count - 1) {
        e.preventDefault();
        onMove(index, index + 1);
      }
    },
  });
  return { listRef, drag, handle };
}

/**
 * Swipe down to close: pull from the top of the sheet, or from its content
 * when that is scrolled to the top. Typing fields and drag handles are left alone.
 */
export function useSwipeDown(onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const cleanup = useRef<(() => void) | null>(null);
  // A callback ref: the sheet's content mounts a moment after this component.
  return React.useCallback((wrap: HTMLDivElement | null) => {
    cleanup.current?.();
    cleanup.current = null;
    const sheet = wrap?.parentElement;
    if (!wrap || !sheet) return;
    let y0 = 0;
    let t0 = 0;
    let dy = 0;
    let tracking = false;
    let dragging = false;
    let inBody: HTMLElement | null = null;
    const reset = () => {
      sheet.style.transition = "transform 180ms ease-out";
      sheet.style.transform = "";
    };
    const start = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      tracking = !target.closest("input, textarea, select, .ts-grip, .ts-menu") && e.touches.length === 1;
      dragging = false;
      dy = 0;
      if (!tracking) return;
      y0 = e.touches[0].clientY;
      t0 = Date.now();
      inBody = target.closest<HTMLElement>(".ts-body");
    };
    const move = (e: TouchEvent) => {
      if (!tracking) return;
      dy = e.touches[0].clientY - y0;
      if (!dragging) {
        if (dy < 8) {
          if (dy < -8) tracking = false;
          return;
        }
        if (inBody && inBody.scrollTop > 0) {
          tracking = false;
          return;
        }
        dragging = true;
        sheet.style.transition = "none";
      }
      e.preventDefault();
      sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const end = () => {
      if (!tracking || !dragging) {
        tracking = false;
        return;
      }
      tracking = false;
      dragging = false;
      const fast = dy > 40 && dy / Math.max(1, Date.now() - t0) > 0.5;
      if (dy > 110 || fast) {
        sheet.style.transition = "transform 160ms ease-in";
        sheet.style.transform = "translateY(100%)";
        window.setTimeout(() => onCloseRef.current(), 150);
      } else {
        reset();
      }
    };
    wrap.addEventListener("touchstart", start, { passive: true });
    wrap.addEventListener("touchmove", move, { passive: false });
    wrap.addEventListener("touchend", end);
    wrap.addEventListener("touchcancel", reset);
    cleanup.current = () => {
      wrap.removeEventListener("touchstart", start);
      wrap.removeEventListener("touchmove", move);
      wrap.removeEventListener("touchend", end);
      wrap.removeEventListener("touchcancel", reset);
    };
  }, []);
}

function readAloudText(task: Task, when: string, children: Task[]): string {
  const parts = [task.title, when];
  if (task.nextAction.trim()) parts.push(`Next action: ${task.nextAction}`);
  if (task.notes.trim()) parts.push(`Notes: ${task.notes}`);
  const steps = [
    ...children.map(c => `${c.title}${c.state === "done" ? ", done" : ""}`),
    ...task.checklist.map(s => `${s.text}${s.done ? ", done" : ""}`),
  ];
  if (steps.length) parts.push(`Steps: ${steps.join("; ")}.`);
  return parts.join(". ");
}

/** The trace, open: this step up its main homes to the Pillar (read only). */
export function TraceList({ title, trace, onFix }: { title: string; trace: Trace; onFix?: () => void }) {
  return (
    <ol className="ts-trace-list">
      <li className="ts-trace-rung ts-trace-this">
        <span className="ts-trace-level">This step</span>
        <span className="ts-trace-title">{title}</span>
      </li>
      {trace.rungs.map(r => (
        <li key={r.id} className="ts-trace-rung">
          <span className="ts-trace-level">{r.code && <span className="ts-trace-code">{r.code} · </span>}{r.level}</span>
          <span className="ts-trace-title">{r.title}</span>
        </li>
      ))}
      {trace.stop && (
        <li className="ts-trace-rung ts-trace-stop">
          <span>◇ {traceStopText(trace.stop)}</span>
          {onFix && (
            <button type="button" className="ts-trace-fix" onClick={onFix}>
              {trace.stop.kind === "no-project" ? "Give it a home" : "Open Pillars & Goals"}
            </button>
          )}
        </li>
      )}
      {trace.imperatives.length > 0 && (
        <li className="ts-trace-imp">
          <span className="ts-green" aria-hidden="true" />
          Serves the Imperative {trace.imperatives.join(" and ")}{trace.stop ? "." : ", all the way up."}
        </li>
      )}
    </ol>
  );
}

export default function TaskSheet(p: TaskSheetProps) {
  const { workspace, today, minute } = p;
  const tasks = workspace.tasks;
  const current = tasks.find(t => t.id === p.task.id);
  const task = current ?? p.task;
  const locked = !!p.readOnly || !current;
  const children = useMemo(() => childrenOf(tasks, task.id), [tasks, task.id]);
  const parent = useMemo(() => parentOf(tasks, task), [tasks, task]);
  const progress = useMemo(() => subtaskProgress(tasks, task.id), [tasks, task.id]);
  const places = useMemo(() => placesOf(workspace), [workspace]);
  const place = task.placeId ? places.find(pl => pl.id === task.placeId) : undefined;
  const green = effectiveTaskRole(task, workspace) === "direction";
  const home = placeLabel(task, workspace.projects) ?? "No Why yet";
  const when = whenLine(task, today);
  const clash = overdueClash(workspace, task, today, minute);
  const rule = repeatRuleOf(task);
  const skip = p.onSkipThis && !locked ? skipLabel(task, today) : null;
  const activeImperatives = (workspace.imperatives ?? []).filter(i => i.status === "active");
  const linkedImperatives = task.compass.imperativesSuggested ? [] : task.compass.imperativeIds;
  const photoCount = task.photos?.length ?? 0;
  const trace = useMemo(() => {
    const inside = !task.projectId && task.compass.catchAll && task.compass.catchAllConfirmed ? CATCH_ALL_LABEL[task.compass.catchAll] : null;
    return traceOf(workspace, task, pillarBoard(workspace, today), inside);
  }, [workspace, task, today]);
  const [traceOpen, setTraceOpenState] = useState(traceOpenMemory);
  const setTraceOpen = (open: boolean) => {
    traceOpenMemory = open;
    setTraceOpenState(open);
  };

  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [whenOpen, setWhenOpen] = useState(!!p.openWhen);
  const [tool, setTool] = useState<Tool | null>(null);
  const [saved, setSaved] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [nextAction, setNextAction] = useState(task.nextAction);
  const [notes, setNotes] = useState(task.notes);
  const [adding, setAdding] = useState<string | null>(null);

  // Follow saved changes (Undo, another device) when the field isn't being typed in.
  const typing = useRef<string | null>(null);
  useEffect(() => {
    if (typing.current !== "title") setTitle(task.title);
    if (typing.current !== "next") setNextAction(task.nextAction);
    if (typing.current !== "notes") setNotes(task.notes);
  }, [task.title, task.nextAction, task.notes]);

  const savedTimer = useRef<number | null>(null);
  const apply = (change: CardChange): boolean => {
    if (locked) return false;
    const ok = p.onApply(change);
    if (ok) {
      setSaved(true);
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), 2000);
    }
    return ok;
  };
  useEffect(() => () => {
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
  }, []);

  // Text saves as you go: when you leave the field, and when the sheet closes.
  const drafts = useRef({ title, nextAction, notes });
  drafts.current = { title, nextAction, notes };
  const flush = () => {
    if (locked) return;
    const d = drafts.current;
    const t = tasks.find(x => x.id === task.id);
    if (!t) return;
    if (d.title.trim() && d.title.trim() !== t.title) apply((x, all) => setCardTitle(x, d.title, stamp(), all));
    if (d.nextAction.trim() !== t.nextAction.trim()) apply((x, all) => setFirstStep(x, d.nextAction, stamp(), all));
    if (d.notes !== t.notes) apply(x => ({ ...x, notes: d.notes.slice(0, 20000), updatedAt: stamp() }));
  };
  const close = () => {
    flush();
    p.onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const swipeRef = useSwipeDown(() => closeRef.current());

  const subReorder = useReorder(children.length, (from, to) => {
    const ids = moveItem(children.map(c => c.id), from, to);
    if (p.onReorderSubtasks(task.id, ids)) setSaved(true);
  });
  const stepReorder = useReorder(task.checklist.length, (from, to) =>
    apply(x => setSteps(x, moveItem(x.checklist, from, to), stamp(), "Steps reordered on the task sheet."))
  );

  const total = progress.total + task.checklist.length;
  const doneCount = progress.done + task.checklist.filter(s => s.done).length;
  const pickTool = (t: Tool) => setTool(cur => (cur === t ? null : t));
  const choices = useMemo(() => placeChoices(workspace, 50), [workspace]);
  const moveHome = (target: CardPlace) => {
    apply((x, all) => setPlace(x, target, stamp(), all, workspace.projects));
    setTool(null);
  };

  const zones = zoneChoices(blocksOf(workspace));
  const zoneName = task.zoneId ? blocksOf(workspace).blocks.find(b => b.id === task.zoneId)?.name ?? "" : "";
  const toolValue: Record<"reminder" | "place" | "zone" | "photo" | "compass", string> = {
    reminder: reminderSummary(task),
    place: place?.name ?? "",
    zone: zoneName,
    photo: photoCount ? `${photoCount} photo${photoCount === 1 ? "" : "s"}` : "",
    compass: linkedImperatives.length === 1
      ? workspace.imperatives.find(i => i.id === linkedImperatives[0])?.title ?? ""
      : linkedImperatives.length > 1 ? `${linkedImperatives.length} Imperatives` : "",
  };
  const tools: { key: "reminder" | "place" | "zone" | "photo" | "compass"; label: string; icon: ReactNode }[] = [
    { key: "reminder", label: "Reminder", icon: <Bell size={20} aria-hidden="true" /> },
    { key: "place", label: "Where", icon: <MapPin size={20} aria-hidden="true" /> },
    // Zone only once there are blocks to belong to (2026-12-27).
    ...(zones.length || task.zoneId ? [{ key: "zone" as const, label: "Zone", icon: <Timer size={20} aria-hidden="true" /> }] : []),
    { key: "photo", label: "Photo", icon: <Paperclip size={20} aria-hidden="true" /> },
    { key: "compass", label: "Compass", icon: <Compass size={20} aria-hidden="true" /> },
  ];

  return (
    <Sheet open onOpenChange={open => !open && close()}>
      <SheetContent side="bottom" className="task-sheet" aria-describedby="task-sheet-desc">
        <div ref={swipeRef} className="ts-wrap">
        <div className="ts-grabber" aria-hidden="true" />
        {parent && (
          <button type="button" className="ts-parent" onClick={() => { flush(); p.onOpenTask(parent); }}>
            <ArrowLeft size={14} aria-hidden="true" /> Part of <strong>{parent.title}</strong>
          </button>
        )}
        <div className="ts-top">
          <button
            type="button"
            className="ts-home"
            disabled={locked}
            aria-expanded={tool === "home"}
            aria-label={`Why: ${home}. Tap to change`}
            onClick={() => pickTool("home")}
          >
            <FolderClosed size={16} aria-hidden="true" />
            <span>{home}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <span className="ts-saved" aria-live="polite">{saved ? "Saved" : ""}</span>
          <button type="button" className="ts-more" aria-label="More" aria-expanded={menu} onClick={() => { setMenu(!menu); setConfirmDelete(false); }}>
            <MoreVertical size={20} aria-hidden="true" />
          </button>
          {menu && <button type="button" className="ts-menu-backdrop" tabIndex={-1} aria-hidden="true" onClick={() => { setMenu(false); setConfirmDelete(false); }} />}
          {menu && (
            <div className="ts-menu" role="menu">
              {!confirmDelete ? (
                <>
                  {p.onRead && (
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); p.onRead!(readAloudText(task, when, children)); }}>
                      Read aloud
                    </button>
                  )}
                  <button type="button" role="menuitem" disabled={!p.canUndo || !!p.readOnly} onClick={() => { setMenu(false); p.onUndo(); }}>
                    Undo
                  </button>
                  <button type="button" role="menuitem" disabled={locked} onClick={() => { setMenu(false); flush(); p.onAllSettings(); }}>
                    All settings
                  </button>
                  <button type="button" role="menuitem" className="ts-menu-sep" disabled={locked} onClick={() => setConfirmDelete(true)}>
                    Delete…
                  </button>
                </>
              ) : (
                <div className="ts-confirm">
                  <p>Delete “{task.title}”?{children.length ? " Its subtasks stay, as tasks of their own." : ""} Undo brings it back.</p>
                  <div>
                    <button type="button" className="tp-btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
                    <button type="button" className="tp-btn" onClick={() => { setMenu(false); if (p.onDelete(task.id)) p.onClose(); }}>Delete</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {tool === "home" && (
          <div className="ts-pane" aria-label="Why">
            <div className="ts-chips">
              {choices.projects.map(pr => (
                <button key={pr.id} type="button" className={`ts-chip${task.projectId === pr.id ? " on" : ""}`} aria-pressed={task.projectId === pr.id} onClick={() => moveHome({ kind: "project", projectId: pr.id })}>
                  {pr.title}
                </button>
              ))}
              {choices.catchAlls.map(c => (
                <button key={c} type="button" className={`ts-chip${!task.projectId && task.compass.catchAll === c ? " on" : ""}`} onClick={() => moveHome({ kind: "catch-all", catchAll: c })}>
                  {CATCH_ALL_LABEL[c]}
                </button>
              ))}
              <button type="button" className="ts-chip" onClick={() => moveHome({ kind: "none" })}>No Why yet</button>
            </div>
          </div>
        )}

        <div className="ts-when-row">
        <button type="button" className="ts-when" disabled={locked} aria-expanded={whenOpen} onClick={() => setWhenOpen(!whenOpen)}>
          <CalendarDays size={16} aria-hidden="true" />
          <span>{when}</span>
          {rule && <Repeat size={14} aria-label={describeRepeat(rule)} />}
          {clash && <span className="ts-overdue">overdue</span>}
        </button>
        {skip && (
          <button type="button" className="ts-chip ts-skip" onClick={() => { flush(); if (p.onSkipThis!(task.id)) p.onClose(); }}>
            {skip}
          </button>
        )}
        {task.state !== "done" && <JustFive taskId={task.id} title={task.title} className="ts-chip" onStarted={close} />}
        </div>
        {clash && <p className="ts-clash">{clashText(clash)}</p>}
        {whenOpen && (
          <div className="ts-pane" aria-label="Change when">
            <div className="ts-chips">
              {quickDays(today).map(d => (
                <button
                  key={d.label}
                  type="button"
                  className={`ts-chip${(task.schedule.date ?? null) === d.date ? " on" : ""}`}
                  onClick={() => apply(x => setSheetWhen(x, { date: d.date }, stamp()))}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="ts-when-fields">
              <label>
                <span>Day</span>
                <input type="date" value={task.schedule.date ?? ""} onChange={e => apply(x => setSheetWhen(x, { date: e.target.value || null }, stamp()))} />
              </label>
              <label>
                <span>Time</span>
                <input
                  type="time"
                  value={task.schedule.time ?? ""}
                  onChange={e => apply(x => setSheetWhen(x, { date: x.schedule.date ?? today, time: e.target.value || null }, stamp()))}
                />
              </label>
              <button type="button" className="tp-btn" onClick={() => setWhenOpen(false)}>Close</button>
            </div>
            {task.schedule.time && (
              <label className="ts-quiet-switch">
                <input type="checkbox" checked={!!task.quiet} onChange={e => { const on = e.target.checked; apply(x => setTaskQuiet(x, on, stamp())); }} />
                <span>Quiet: no block or 5-minute sounds while this is on</span>
              </label>
            )}
          </div>
        )}

        <div className="ts-body">
          <div className="ts-title-row">
            {green && <span className="ts-green" title="Imperative work" aria-label="Imperative work" />}
            <SheetTitle className="sr-only">{task.title}</SheetTitle>
            <SheetDescription id="task-sheet-desc" className="sr-only">
              {locked ? "Read-only while this workspace is loading or recovering." : "Change anything here; it saves as you go."}
            </SheetDescription>
            <label className="ts-done">
              <input
                type="checkbox"
                checked={task.state === "done"}
                disabled={locked || !!task.parent?.suggested}
                aria-label={task.state === "done" ? `Reopen ${task.title}` : `Mark ${task.title} done`}
                onChange={e => { if (e.currentTarget.checked) p.onDone(task.id); else p.onReopen(task.id); }}
              />
            </label>
            <button type="button" className="ts-icon" disabled={locked} aria-expanded={tool === "icon"} aria-label={task.icon ? `Icon ${task.icon}. Tap to change` : "Add an icon"} onClick={() => pickTool("icon")}>
              {task.icon ?? "+ Icon"}
            </button>
            <textarea
              className="ts-title"
              aria-label="Title"
              rows={1}
              value={title}
              readOnly={locked}
              onFocus={() => { typing.current = "title"; }}
              onChange={e => setTitle(e.target.value.replace(/\n/g, " "))}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
              onBlur={() => { typing.current = null; if (!title.trim()) setTitle(task.title); else flush(); }}
            />
          </div>

          <label className="ts-field">
            <span>Next action</span>
            <textarea
              rows={1}
              value={nextAction}
              readOnly={locked}
              placeholder="Tap to add the next action"
              onFocus={() => { typing.current = "next"; }}
              onChange={e => setNextAction(e.target.value)}
              onBlur={() => { typing.current = null; flush(); }}
            />
          </label>
          <label className="ts-field">
            <span>Notes</span>
            <textarea
              rows={2}
              value={notes}
              readOnly={locked}
              placeholder="Tap to add notes"
              onFocus={() => { typing.current = "notes"; }}
              onChange={e => setNotes(e.target.value)}
              onBlur={() => { typing.current = null; flush(); }}
            />
          </label>
          <LinkRow link={task.link} />

          {task.parent?.suggested && parent && (
            <div className="ts-suggest">
              <span>Suggested as a subtask of “{parent.title}”.</span>
              <button type="button" className="tp-btn" disabled={locked} onClick={() => p.onConfirmSuggestion(task.id, task.parent!.id)}>Confirm</button>
              <button type="button" className="tp-btn" disabled={locked} onClick={() => p.onDismissSuggestion(task.id, task.parent!.id)}>Dismiss</button>
            </div>
          )}

          <section className="ts-steps" aria-label="Steps">
            {total > 0 && (
              <div className="ts-steps-head">
                <span>Steps · {doneCount} of {total}</span>
                {children.some(c => c.parent?.suggested) && (
                  <button type="button" className="tp-btn" disabled={locked} onClick={() => p.onConfirmAll(task.id)}>Confirm all</button>
                )}
              </div>
            )}
            {children.length > 0 && (
              <ul ref={subReorder.listRef} aria-label={`Subtasks of ${task.title}`}>
                {children.map((c, i) => {
                  const suggested = !!c.parent?.suggested;
                  const done = c.state === "done";
                  const dragging = subReorder.drag?.from === i;
                  const over = subReorder.drag && subReorder.drag.to === i && !dragging;
                  return (
                    <li key={c.id} data-row className={`ts-step${done ? " is-done" : ""}${dragging ? " is-dragging" : ""}${over ? " is-over" : ""}`}>
                      <button {...subReorder.handle(i, c.title, locked)}><GripVertical size={16} aria-hidden="true" /></button>
                      <input
                        type="checkbox"
                        checked={done}
                        disabled={locked || done || suggested}
                        aria-label={done ? `${c.title} is done` : `Mark ${c.title} done`}
                        onChange={() => p.onCompleteSubtask(c.id)}
                      />
                      <button type="button" className="ts-step-open" onClick={() => { flush(); p.onOpenTask(c); }}>
                        {c.title}
                      </button>
                      {suggested && (
                        <span className="ts-step-suggest">
                          <button type="button" className="text-button" disabled={locked} aria-label={`Confirm suggested subtask ${c.title}`} onClick={() => p.onConfirmSuggestion(c.id, task.id)}>Confirm</button>
                          <button type="button" className="text-button" disabled={locked} aria-label={`Dismiss suggested subtask ${c.title}`} onClick={() => p.onDismissSuggestion(c.id, task.id)}>Dismiss</button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {task.checklist.length > 0 && (
              <ul ref={stepReorder.listRef} aria-label="Small steps">
                {task.checklist.map((s, i) => {
                  const dragging = stepReorder.drag?.from === i;
                  const over = stepReorder.drag && stepReorder.drag.to === i && !dragging;
                  return (
                    <li key={s.id} data-row className={`ts-step${s.done ? " is-done" : ""}${dragging ? " is-dragging" : ""}${over ? " is-over" : ""}`}>
                      <button {...stepReorder.handle(i, s.text, locked)}><GripVertical size={16} aria-hidden="true" /></button>
                      <input
                        type="checkbox"
                        checked={s.done}
                        disabled={locked}
                        aria-label={s.done ? `Untick ${s.text}` : `Tick ${s.text}`}
                        onChange={() =>
                          apply(x => setSteps(x, x.checklist.map(c => (c.id === s.id ? { ...c, done: !c.done } : c)), stamp(), s.done ? "Step unticked on the task sheet." : "Step ticked on the task sheet."))
                        }
                      />
                      <input
                        className="ts-step-text"
                        aria-label="Step"
                        defaultValue={s.text}
                        readOnly={locked}
                        onBlur={e => {
                          const text = e.currentTarget.value.trim();
                          if (!text) apply(x => setSteps(x, x.checklist.filter(c => c.id !== s.id), stamp(), "Step removed on the task sheet."));
                          else if (text !== s.text) apply(x => setSteps(x, x.checklist.map(c => (c.id === s.id ? { ...c, text } : c)), stamp(), "Step changed on the task sheet."));
                        }}
                        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {adding !== null ? (
              <input
                className="ts-add-input"
                autoFocus
                aria-label="New step"
                placeholder="New step"
                value={adding}
                onChange={e => setAdding(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    if (adding.trim()) apply(x => addStep(x, adding, stamp(), `step-${Date.now().toString(36)}`));
                    setAdding("");
                  } else if (e.key === "Escape") {
                    setAdding(null);
                  }
                }}
                onBlur={() => {
                  if (adding.trim()) apply(x => addStep(x, adding, stamp(), `step-${Date.now().toString(36)}`));
                  setAdding(null);
                }}
              />
            ) : (
              <button type="button" className="ts-add" disabled={locked} onClick={() => setAdding("")}>+ Add</button>
            )}
          </section>
          {p.lists}
          <section className="ts-trace" aria-label="Why: trace to the Pillar">
            <button type="button" className="ts-trace-head" aria-expanded={traceOpen} onClick={() => setTraceOpen(!traceOpen)}>
              <span>Why · trace to the Pillar</span>
              {!traceOpen && (
                <span className="ts-trace-peek">
                  {trace.stop ? "◇ stops short" : `${trace.rungs[trace.rungs.length - 1].code} ${trace.rungs[trace.rungs.length - 1].title}`}
                </span>
              )}
              <ChevronDown size={14} aria-hidden="true" className={traceOpen ? "ts-trace-up" : undefined} />
            </button>
            {traceOpen && (
              <TraceList
                title={task.title}
                trace={trace}
                onFix={trace.stop?.kind === "no-project" ? (locked ? undefined : () => setTool("home")) : p.onOpenBoard && (() => { flush(); p.onOpenBoard!(); })}
              />
            )}
          </section>
        </div>

        {tool && tool !== "home" && (
          <div className="ts-pane ts-tool-pane" aria-label={tool === "icon" ? "Icon" : tools.find(t => t.key === tool)?.label}>
            {tool === "icon" && (
              <IconPicker
                workspace={workspace}
                value={task.icon ?? null}
                disabled={locked}
                onPick={icon => {
                  if (apply(x => setTaskIcon(x, icon, stamp()))) setTool(null);
                }}
              />
            )}
            {tool === "reminder" && (
              task.schedule.date && task.schedule.time ? (
                <div className="ts-chips">
                  {REMINDER_CHOICES.map(c => (
                    <button key={c.minutes} type="button" className={`ts-chip${hasReminder(task, c.minutes) ? " on" : ""}`} aria-pressed={hasReminder(task, c.minutes)} onClick={() => apply(x => toggleReminder(x, c.minutes, stamp()))}>
                      {c.label}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="ts-quiet">Give it a time on the When line first, then choose when to be reminded.{place ? " It also reminds you at its place (see Where)." : ""}</p>
              )
            )}
            {tool === "place" && (
              <>
                <select
                  aria-label="Where"
                  value={task.placeId ?? ""}
                  disabled={locked}
                  onChange={e => apply(x => setTaskPlace(x, e.target.value || null, places, stamp()))}
                >
                  <option value="">No place</option>
                  {places.map(pl => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
                </select>
                {place && (
                  <div className="ts-chips">
                    {(["arrive", "leave", "both"] as PlaceWhen[]).map(w => (
                      <button key={w} type="button" className={`ts-chip${placeWhenOf(task) === w ? " on" : ""}`} aria-pressed={placeWhenOf(task) === w} onClick={() => apply(x => setTaskPlaceWhen(x, w, stamp()))}>
                        {w === "arrive" ? "When I arrive" : w === "leave" ? "As I leave" : "Both"}
                      </button>
                    ))}
                  </div>
                )}
                <p className="ts-quiet">A new place, or a Remind me line: ⋮ › All settings.</p>
              </>
            )}
            {tool === "zone" && (
              <>
                <select
                  aria-label="Zone"
                  value={task.zoneId ?? ""}
                  disabled={locked}
                  onChange={e => apply(x => setTaskZone(x, e.target.value || null, stamp()))}
                >
                  <option value="">No zone</option>
                  {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
                <p className="ts-quiet">The block it belongs in. Until it has a time, it waits in that block's tray on the Calendar's Day view.</p>
              </>
            )}
            {tool === "photo" && (p.photos ?? <p className="ts-quiet">Photos need sync to be on.</p>)}
            {tool === "compass" && (
              activeImperatives.length ? (
                <div className="ts-chips">
                  {activeImperatives.map(imp => {
                    const on = linkedImperatives.includes(imp.id);
                    return (
                      <button key={imp.id} type="button" className={`ts-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => apply(x => toggleImperative(x, imp.id, imp.title, stamp()))}>
                        {imp.title}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="ts-quiet">No active Imperatives yet.</p>
              )
            )}
          </div>
        )}

        <div className="ts-bar" role="group" aria-label="Task tools">
          {tools.map(t => (
            <button
              key={t.key}
              type="button"
              className={`ts-tool${tool === t.key ? " on" : ""}`}
              aria-pressed={tool === t.key}
              disabled={locked && t.key !== "photo"}
              onClick={() => pickTool(t.key)}
            >
              {t.icon}
              <span>{t.label}</span>
              {toolValue[t.key] && <span className="ts-tool-value">{toolValue[t.key]}</span>}
            </button>
          ))}
        </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
