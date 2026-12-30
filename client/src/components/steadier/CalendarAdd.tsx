import React, { useState } from "react";
import { adelaideClock, minutesToTime, timeToMinutes } from "../../domain/time";
import { addStart, carryFrom, eventTask, lengthBetween, type AddCarry, type AddKind } from "../../domain/calendarAdd";
import type { Task, Workspace } from "../../domain/types";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { BlockSheet, nudgePhone, rangeText } from "./BlocksView";
import AddTabs from "./AddTabs";

interface Props {
  kind: "event" | "block";
  carry: AddCarry;
  workspace: Workspace;
  readOnly: boolean;
  onMutate: (update: (w: Workspace) => Workspace) => boolean;
  onSwitch: (kind: AddKind, carry: AddCarry) => void;
  /** Saved: say so, with Undo. */
  onAdded: (message: string) => void;
  onClose: () => void;
}

/** The + button with Event or Block picked. Task is the usual capture box. */
export default function CalendarAdd({ kind, carry, workspace, readOnly, onMutate, onSwitch, onAdded, onClose }: Props) {
  const [clock] = useState(() => adelaideClock());
  const opened = addStart(carry, clock.date, clock.minutes);
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="capture-dialog cap-dialog">
        <DialogTitle className="sr-only">{kind === "event" ? "New event" : "New block"}</DialogTitle>
        <DialogDescription className="sr-only">Give it a name, a day, a start and an end.</DialogDescription>
        {kind === "event" ? (
          <EventForm
            carry={carry}
            opened={opened}
            readOnly={readOnly}
            onSwitch={onSwitch}
            onSave={task => {
              if (!onMutate(w => ({ ...w, tasks: [...w.tasks, task] }))) return false;
              const start = timeToMinutes(task.schedule.time!);
              onAdded(`Event added: ${task.title} · ${rangeText(start, start + task.schedule.minutes!)}`);
              onClose();
              return true;
            }}
          />
        ) : (
          <BlockSheet
            sheet={{ mode: "new", start: opened.start, minutes: opened.minutes, name: carry.title }}
            workspace={workspace}
            tasks={workspace.tasks}
            day={opened.date}
            today={clock.date}
            readOnly={readOnly}
            onClose={onClose}
            change={update => {
              let next: Workspace | null = null;
              const ok = onMutate(w => (next = update(w)));
              if (ok && next) nudgePhone(next);
              return ok;
            }}
            withUndo={() => {}}
            onAdded={onAdded}
            tabs={now => <AddTabs kind="block" onPick={to => onSwitch(to, carryFrom(carry, opened, now))} />}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EventForm({
  carry,
  opened,
  readOnly,
  onSwitch,
  onSave,
}: {
  carry: AddCarry;
  opened: { date: string; start: number; minutes: number };
  readOnly: boolean;
  onSwitch: Props["onSwitch"];
  onSave: (task: Task) => boolean;
}) {
  const [name, setName] = useState(carry.title);
  const [date, setDate] = useState(opened.date);
  const [start, setStart] = useState(minutesToTime(opened.start));
  const [end, setEnd] = useState(minutesToTime((opened.start + opened.minutes) % 1440));
  const [error, setError] = useState("");
  const minutes = lengthBetween(start, end);
  const s = timeToMinutes(start);
  return (
    <form
      className="bk-embedded"
      onSubmit={e => {
        e.preventDefault();
        if (readOnly) return;
        if (!name.trim()) return setError("Give the event a name.");
        const task = eventTask(name, date, start, end);
        if (!task) return setError("The end needs to be at least 5 minutes after the start.");
        if (!onSave(task)) setError("That was not saved. Check sync and try again.");
      }}
    >
      <AddTabs kind="event" onPick={to => onSwitch(to, carryFrom(carry, opened, { title: name, date, start, end }))} />
      <div className="bk-field">
        <label htmlFor="ev-name">Name</label>
        <input id="ev-name" value={name} maxLength={300} placeholder="For example, Dentist" autoFocus onChange={e => setName(e.target.value)} disabled={readOnly} />
      </div>
      <div className="bk-field">
        <label htmlFor="ev-day">Day</label>
        <input id="ev-day" type="date" value={date} onChange={e => setDate(e.target.value || date)} disabled={readOnly} />
      </div>
      <div className="bk-row">
        <div className="bk-field">
          <label htmlFor="ev-start">Start</label>
          <input
            id="ev-start"
            type="time"
            value={start}
            onChange={e => {
              if (!e.target.value) return;
              // Moving the start keeps the length.
              setEnd(minutesToTime((timeToMinutes(e.target.value) + minutes) % 1440));
              setStart(e.target.value);
            }}
            disabled={readOnly}
          />
        </div>
        <div className="bk-field">
          <label htmlFor="ev-end">End</label>
          <input id="ev-end" type="time" value={end} onChange={e => setEnd(e.target.value || end)} disabled={readOnly} />
        </div>
      </div>
      <p className="bk-muted">{minutes ? rangeText(s, s + minutes) : ""}</p>
      {error && <p className="bk-warn" role="alert">{error}</p>}
      <button type="submit" className="tp-btn bk-primary" disabled={readOnly}>Save</button>
    </form>
  );
}
