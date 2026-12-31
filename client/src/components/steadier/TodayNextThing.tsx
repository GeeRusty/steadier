import { iconTitle } from "../../domain/taskIcon";
import { JustFive } from "./TimeAids";
import React, { useMemo, useState } from "react";
import type { Task, Workspace } from "../../domain/types";
import { poolTasks, passOverThreshold, taskPassOvers, pastDueTasks } from "../../domain/anchorPlanning";
import { parentOf } from "../../domain/subtasks";
import V2FoldableCard from "./V2FoldableCard";
import BookTimePane from "./BookTimePane";
import type { BookChoice } from "../../domain/bookTime";
import { freeNow, taskContext, type Here } from "../../domain/todayTop";
import { todayPlan } from "../../domain/todayPlan";
import { DEFAULT_PLANNING, timeToMinutes } from "../../domain/time";

/** The context tags under a task: only the ones that apply. Never a ranking. */
function ContextTags({ tags }: { tags: { kind: string; text: string }[] }) {
  if (!tags.length) return null;
  return (
    <span className="tn-ctx">
      {tags.map(tag => (
        <span key={tag.kind} className={`tn-tag tn-tag--${tag.kind}`}>
          {tag.text}
        </span>
      ))}
    </span>
  );
}

interface Props {
  workspace: Workspace;
  tasks: Task[];
  day: string;
  minute: number;
  readOnly: boolean;
  onChoose: (taskId: string, when: string, doAction: string) => boolean;
  onDone: (taskId: string) => boolean;
  onNotNow: (taskId: string) => boolean;
  onStillOn: (taskId: string) => boolean;
  onDrop: (taskId: string) => boolean;
  /** Opens All work filtered to past-due items. Display only. */
  onOpenPastDue?: () => void;
  /** Optional read-only content between the primary Next thing and Pool cards. */
  afterNextThing?: React.ReactNode;
  /** Today keeps the Pool folded until asked. */
  poolFolded?: boolean;
  /** Where the phone is, for distances on the place tag. */
  here?: Here | null;
  /** Today shows its own Next thing above, so only the Pool is drawn here. */
  poolOnly?: boolean;
  /** Tasks already on the page (Next thing, its suggestions): left out of the Pool so nothing shows twice. */
  hideIds?: string[];
  /** Tapping a Pool title opens the task sheet, as everywhere else. */
  onOpen?: (task: Task) => void;
  /** Book a time / Just the day. Returns false when not saved. */
  onBook?: (taskId: string, choice: BookChoice) => boolean;
}

export default function TodayNextThing({
  workspace,
  tasks,
  day,
  minute,
  readOnly,
  onChoose,
  onDone,
  onNotNow,
  onStillOn,
  onDrop,
  onOpenPastDue,
  afterNextThing,
  poolFolded = false,
  here = null,
  poolOnly = false,
  hideIds = [],
  onOpen,
  onBook,
}: Props) {
  const [choosingId, setChoosingId] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [editingSelected, setEditingSelected] = useState(false);
  const [whenDraft, setWhenDraft] = useState("");
  const [doDraft, setDoDraft] = useState("");
  const [status, setStatus] = useState("");
  const pastDueCount = useMemo(
    () => pastDueTasks(tasks, day).length,
    [tasks, day]
  );
  const available = useMemo(
    () => poolTasks(tasks, day, minute),
    [tasks, day, minute]
  );
  const selected = workspace.nextThing?.date === day
    ? available.find(task => task.id === workspace.nextThing?.taskId)
    : undefined;
  const parent = selected ? parentOf(tasks, selected) : undefined;
  const candidates = available.filter(task => task.id !== selected?.id && !hideIds.includes(task.id));
  const threshold = passOverThreshold(workspace);
  const free = useMemo(
    () => freeNow(todayPlan(workspace, tasks, day, minute), minute, timeToMinutes((workspace.planning ?? DEFAULT_PLANNING).dayEnd)),
    [workspace, tasks, day, minute]
  );
  const context = (task: Task) => taskContext(task, workspace, free, here);

  function beginChoose(task: Task, editCurrent = false) {
    setBookingId(null);
    setChoosingId(task.id);
    setEditingSelected(editCurrent);
    setWhenDraft(editCurrent ? workspace.nextThing?.when || "" : "");
    setDoDraft(task.nextAction.trim());
    setStatus("");
    window.setTimeout(() => document.getElementById("next-thing-when")?.focus(), 0);
  }

  function cancelChoice() {
    setChoosingId(null);
    setEditingSelected(false);
    setWhenDraft("");
    setDoDraft("");
  }

  function saveChoice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choosingId || !whenDraft.trim() || !doDraft.trim()) {
      setStatus("Add both a WHEN trigger and one small physical DO action.");
      return;
    }
    if (onChoose(choosingId, whenDraft.trim(), doDraft.trim())) {
      cancelChoice();
      setStatus("Next thing saved. The task remains untimed.");
    } else {
      setStatus("That choice was not saved. Check sync and try again.");
    }
  }

  function choiceForm(taskId: string) {
    const task = tasks.find(item => item.id === taskId);
    const reviewPrompt = task ? taskPassOvers(task) >= threshold : false;
    return (
      <form className="next-thing-choice-form" onSubmit={saveChoice}>
        <p className="next-thing-choice-task"><strong>{task?.title}</strong></p>
        <label className="field" htmlFor="next-thing-when">
          WHEN — a trigger in your own words
          <input
            id="next-thing-when"
            value={whenDraft}
            maxLength={300}
            autoComplete="off"
            placeholder="e.g. after breakfast, when I get home"
            onChange={event => setWhenDraft(event.target.value)}
            disabled={readOnly}
            required
          />
          <span className="small muted">
            On Android, open the app’s Tools → Voice panel and tap “Place in open field” to insert a reviewed draft here.
          </span>
        </label>
        <label className="field" htmlFor="next-thing-do">
          DO — one small physical first action
          <input
            id="next-thing-do"
            value={doDraft}
            maxLength={500}
            autoComplete="off"
            placeholder="e.g. put the form and pen on the table"
            onChange={event => setDoDraft(event.target.value)}
            disabled={readOnly}
            required
          />
        </label>
        {reviewPrompt && (
          <div className="pass-over-prompt" role="group" aria-label={`Still on, or dropped: ${task?.title}`}>
            <span>Still on, or dropped?</span>
            <button type="button" className="text-button" disabled={readOnly} onClick={() => onStillOn(taskId)}>Still on</button>
            <button type="button" className="text-button" disabled={readOnly} onClick={() => onDrop(taskId)}>Dropped</button>
          </div>
        )}
        <div className="next-thing-actions">
          <button type="submit" className="button primary small-button" disabled={readOnly}>Save WHEN and DO</button>
          <button type="button" className="text-button" onClick={cancelChoice}>Cancel</button>
        </div>
      </form>
    );
  }

  return (
    <div className="today-next-pool v2-next-pool">
      {!poolOnly && (<V2FoldableCard
        title="Next thing"
        storageKey="today-next-thing"
        defaultOpen
        className={`v2-next-card${selected && context(selected).green ? " tn-green" : ""}`}
      >
        <div className="v2-next-content" aria-live="polite">
          {selected && choosingId === selected.id ? (
            choiceForm(selected.id)
          ) : selected ? (
            <>
              <div className="next-thing-fields v2-next-fields">
                <button type="button" className="v2-next-when" onClick={() => beginChoose(selected, true)}>
                  <strong>When</strong> {workspace.nextThing?.when || "Add a trigger"}
                </button>
                <button
                  type="button"
                  className="next-thing-title v2-next-title"
                  onClick={() => beginChoose(selected, true)}
                  aria-label={`Edit the DO action for ${selected.title}`}
                >
                  {selected.nextAction.trim() || "Add one small physical first action."}
                </button>
                <p className="v2-next-for">
                  for: {parent?.title || selected.title}
                </p>
                <ContextTags tags={context(selected).tags} />
              </div>
              <div className="next-thing-actions v2-next-actions">
                <button
                  type="button"
                  className="button primary small-button"
                  disabled={readOnly}
                  onClick={() => setStatus(onDone(selected.id) ? "Done." : "It was not saved. Check sync and try again.")}
                >
                  Done
                </button>
                <button
                  type="button"
                  className="button secondary small-button"
                  disabled={readOnly}
                  onClick={() => setStatus(onNotNow(selected.id) ? "Returned to the untimed pool. No penalty." : "It was not saved. Check sync and try again.")}
                >
                  Not now
                </button>
              </div>
            </>
          ) : choosingId && editingSelected ? (
            choiceForm(choosingId)
          ) : (
            <p className="small muted">No task chosen. Choose a task from Pool when you’re ready.</p>
          )}
          {status && <p className="small" role="status">{status}</p>}
        </div>
      </V2FoldableCard>)}

      {!poolOnly && afterNextThing}

      <V2FoldableCard
        title="Pool"
        count={candidates.length}
        storageKey={poolFolded ? "overview-task-pool" : "today-task-pool"}
        defaultOpen={!poolFolded}
        className="v2-pool-card"
      >
        {pastDueCount > 0 && onOpenPastDue && (
          <button
            type="button"
            className="text-button v2-past-due-link"
            onClick={onOpenPastDue}
            aria-label={`${pastDueCount} past due. Open the Past due list in All work`}
          >
            Past due: {pastDueCount} · View
          </button>
        )}
        {candidates.length ? (
          <ul className="today-pool-list v2-pool-list">
            {candidates.map(task => {
              const ctx = context(task);
              return (
              <li className={`today-pool-item v2-pool-item${ctx.green ? " tn-green" : ""}`} key={task.id}>
                {onOpen ? (
                  <button
                    type="button"
                    className="today-pool-title v2-pool-task-title"
                    aria-label={`Open ${task.title}`}
                    onClick={() => onOpen(task)}
                  >
                    {iconTitle(task)}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="today-pool-title v2-pool-task-title"
                    aria-label={`${choosingId === task.id ? "Close choice form for" : "Choose"} ${task.title} as Next thing`}
                    onClick={() => choosingId === task.id ? cancelChoice() : beginChoose(task)}
                  >
                    {iconTitle(task)}
                  </button>
                )}
                <ContextTags tags={ctx.tags} />
                {onOpen && onBook && choosingId !== task.id && bookingId !== task.id && (
                  <span className="pool-choices">
                    <button type="button" className="tp-link" disabled={readOnly} onClick={() => beginChoose(task)}>Do it now</button>
                    <span aria-hidden="true">·</span>
                    <button type="button" className="tp-link" disabled={readOnly} onClick={() => { cancelChoice(); setBookingId(task.id); }}>Book a time</button>
                    <JustFive taskId={task.id} title={task.title} className="tp-link" />
                  </span>
                )}
                {choosingId === task.id && !editingSelected && choiceForm(task.id)}
                {bookingId === task.id && onBook && (
                  <BookTimePane
                    task={task}
                    workspace={workspace}
                    today={day}
                    minute={minute}
                    readOnly={readOnly}
                    onBook={choice => {
                      const ok = onBook(task.id, choice);
                      if (ok) setBookingId(null);
                      return ok;
                    }}
                    onCancel={() => setBookingId(null)}
                  />
                )}
              </li>
              );
            })}
          </ul>
        ) : (
          <p className="small muted" role="status">No available tasks in the pool right now.</p>
        )}
      </V2FoldableCard>
    </div>
  );
}
