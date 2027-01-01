import React, { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { adelaideTimestamp } from "../../../../shared/time";
import { blocksOf, dayChange, doneMinutes, endNow, extendToday, lastNote, markDone, tickStep, type DayBlock } from "../../domain/blocks";
import type { BlockEntry, DayEntry, DayList, DayTask } from "../../domain/dayList";
import { spanText } from "../../domain/dayList";
import { clockAmPm, formatCompactDuration, minutesToTime } from "../../domain/time";
import type { Task, Workspace } from "../../domain/types";
import { JobPhoto, JustFive, WrapUpCards } from "./TimeAids";
import { BlockSheet, DoneCard, freeWords, NowCard, nudgePhone, playDoneChime, taskWhen } from "./BlocksView";

interface Props {
  workspace: Workspace;
  tasks: Task[];
  list: DayList;
  day: string;
  today: string;
  minute: number;
  readOnly: boolean;
  /** The block whose sheet is open (also opened from the barrels). */
  openBlock: string | null;
  onOpenBlock: (blockId: string | null) => void;
  onOpenTask: (taskId: string) => void;
  onDone: (taskId: string) => void;
  onAddAt?: (date: string, minute: number) => void;
  onMutate: (change: (w: Workspace) => Workspace) => boolean | void;
  /** Says what happened, with Undo. */
  onUndoToast?: (message: string) => void;
  /** Chips and leave by for one of today's tasks. */
  signals?: (taskId: string) => ReactNode;
  /** Extra buttons for a booking running inside the block that's on. */
  running?: (taskId: string) => ReactNode;
  /** Now cards for bookings and focus outside the block that's on. */
  nowCards?: ReactNode;
  onToday: () => void;
  /** The wrap-up when a block ends: move a task, and the one the check-in is asking about. */
  onMove: (task: Task) => void;
  askingTaskId?: string | null;
  /** Shown in a wrap-up card, so not again under their block. */
  wrapped: ReadonlySet<string>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Friday 25 December" */
export function longDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/** The day under the barrels: Now, then blocks, bookings and free gaps in time order. */
export default function DayListView(p: Props) {
  const [finished, setFinished] = useState<{ blockId: string; name: string; minutes: number; reward?: string } | null>(null);
  const isToday = p.day === p.today;
  const store = blocksOf(p.workspace);

  const change = (update: (w: Workspace) => Workspace): boolean => {
    if (p.readOnly) return false;
    let next: Workspace | null = null;
    const ok = p.onMutate(w => (next = update(w))) !== false;
    if (!ok) toast.error("That was not saved. Check sync and try again.");
    else if (next) nudgePhone(next);
    return ok;
  };
  const withUndo = (text: string, update: (w: Workspace) => Workspace): boolean => {
    const ok = change(update);
    if (ok) p.onUndoToast?.(text);
    return ok;
  };

  const taskRow = (t: DayTask) => (
    <li key={t.taskId} className="bk-card-task">
      {t.done ? (
        <span className="bk-tick" role="img" aria-label={`Done: ${t.title}`}>✓</span>
      ) : t.later ? null : (
        <button type="button" className="bk-tick" aria-label={`Mark done: ${t.title}`} disabled={p.readOnly} onClick={() => p.onDone(t.taskId)}>
          <span aria-hidden="true" />
        </button>
      )}
      <div className="bk-card-task-main">
        <button type="button" className="bk-card-open" onClick={() => p.onOpenTask(t.taskId)}>
          <span className="bk-card-title">{t.title}</span>
          <span>{taskWhen(t)}</span>
        </button>
        {isToday && !t.done && p.signals?.(t.taskId)}
        {isToday && !t.done && p.running?.(t.taskId)}
      </div>
      {isToday && !t.done && !t.later && <JobPhoto task={p.tasks.find(x => x.id === t.taskId)} onOpen={() => p.onOpenTask(t.taskId)} />}
      {isToday && !t.done && !t.later && <JustFive taskId={t.taskId} title={t.title} />}
    </li>
  );
  const taskRows = (tasks: DayTask[]) => (tasks.length ? <ul className="bk-card-tasks">{tasks.map(taskRow)}</ul> : null);

  const blockCard = (e: BlockEntry) => (
    <section key={e.block.block.id} className={`bk-card bk-c-${e.block.block.colour}`} aria-label={e.block.block.name}>
      <button type="button" className="bk-card-open" onClick={() => p.onOpenBlock(e.block.block.id)}>
        <span className="bk-card-top">
          <span className="bk-card-name">
            {e.block.block.icon ? `${e.block.block.icon} ` : ""}
            {e.block.block.name}
          </span>
          <span className="bk-free">{freeWords(e.free)}</span>
        </span>
        <span>{[spanText(e.block.start, e.block.end), e.state].filter(Boolean).join(" · ")}</span>
      </button>
      {taskRows(e.tasks.filter(t => !isToday || !p.wrapped.has(t.taskId)))}
    </section>
  );

  const row = (e: DayEntry) => {
    if (e.kind === "block") return blockCard(e);
    if (e.kind === "task") return <ul key={e.task.taskId} className={`bk-card bk-card--plain bk-card-tasks${e.task.booked ? "" : " bk-card--flex"}`}>{taskRow(e.task)}</ul>;
    const text = (
      <>
        <span>{spanText(e.start, e.end)}</span>
        <span className="bk-free">{freeWords(e.end - e.start)}{p.onAddAt && !p.readOnly ? " · + Add" : ""}</span>
      </>
    );
    return p.onAddAt && !p.readOnly ? (
      <button key={`free-${e.start}`} type="button" className="bk-gap" aria-label={`Free ${spanText(e.start, e.end)}, ${formatCompactDuration(e.end - e.start)}. Add something`} onClick={() => p.onAddAt!(p.day, e.start)}>
        {text}
      </button>
    ) : (
      <p key={`free-${e.start}`} className="bk-gap">{text}</p>
    );
  };

  const done = (b: DayBlock) => {
    const minutes = doneMinutes(b, p.minute);
    if (!withUndo(`Marked ${b.block.name} done.`, w => markDone(w, b.block.id, p.today, p.minute, adelaideTimestamp()))) return;
    playDoneChime();
    setFinished({ blockId: b.block.id, name: b.block.name, minutes, reward: b.block.reward });
  };
  const on = p.list.current?.block ?? null;
  // Undone: the card goes too.
  const stillDone = finished !== null && dayChange(store, finished.blockId, p.today)?.done !== undefined;
  const nothing = !on && !p.list.past.length && !p.list.ahead.length && !p.list.anyTime.length;

  return (
    <div className="bk-daylist">
      {!isToday && (
        <div className="bk-backbar">
          <h2>{longDay(p.day)}</h2>
          <button type="button" className="tp-btn tp-btn-primary" onClick={p.onToday}>
            Back to today
          </button>
        </div>
      )}
      {isToday && on && (
        <div id="today-now">
          <NowCard
            b={on}
            free={p.list.current!.free}
            onOpen={() => p.onOpenBlock(on.block.id)}
            minute={p.minute}
            note={lastNote(store, on.block.id)?.text ?? null}
            readOnly={p.readOnly}
            onTick={i => change(w => tickStep(w, on.block.id, p.today, i))}
            onDone={() => done(on)}
            onMore={() => withUndo(`${on.block.name} runs 10 more minutes.`, w => extendToday(w, on.block.id, p.today, 10))}
            onStop={() => {
              if (withUndo(`${on.block.name} stopped at ${clockAmPm(minutesToTime(p.minute))}.`, w => endNow(w, on.block.id, p.today, p.minute))) p.onOpenBlock(on.block.id);
            }}
          >
            {taskRows(p.list.current!.tasks)}
          </NowCard>
        </div>
      )}
      {isToday && finished && stillDone && (
        <DoneCard
          {...finished}
          onClose={() => setFinished(null)}
          onNote={() => {
            p.onOpenBlock(finished.blockId);
            setFinished(null);
          }}
        />
      )}
      {isToday && p.nowCards}
      {isToday && (
        <WrapUpCards
          workspace={p.workspace}
          tasks={p.tasks}
          day={p.today}
          minute={p.minute}
          leaveOut={p.askingTaskId}
          readOnly={p.readOnly}
          onDone={p.onDone}
          onMove={p.onMove}
          onOpen={task => p.onOpenTask(task.id)}
          onMutate={change}
          onUndoToast={p.onUndoToast}
        />
      )}
      {p.list.past.map(row)}
      {isToday && (
        <p className="bk-nowrule" aria-label={`Now ${clockAmPm(minutesToTime(p.minute))}`}>
          {clockAmPm(minutesToTime(p.minute))}
        </p>
      )}
      {p.list.ahead.map(row)}
      {nothing && <p className="bk-empty">Nothing on this day.</p>}
      {p.list.anyTime.length > 0 && (
        <section aria-label="Any time that day">
          <h3 className="bk-anytime">Any time · no set time</h3>
          <ul className="bk-card bk-card--plain bk-card-tasks">{p.list.anyTime.map(taskRow)}</ul>
        </section>
      )}
      {p.openBlock && (
        <BlockSheet
          key={`${p.openBlock}-${p.day}`}
          sheet={{ mode: "edit", blockId: p.openBlock }}
          workspace={p.workspace}
          tasks={p.tasks}
          day={p.day}
          today={p.today}
          readOnly={p.readOnly}
          onClose={() => p.onOpenBlock(null)}
          change={change}
          withUndo={withUndo}
        />
      )}
    </div>
  );
}
