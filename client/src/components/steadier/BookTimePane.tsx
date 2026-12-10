import React, { useMemo, useState } from "react";
import type { Task, Workspace } from "../../domain/types";
import { shiftDays } from "../../domain/time";
import { bookingOverlaps, bookProblem, dayProblem, defaultLength, overlapText, type BookChoice } from "../../domain/bookTime";

/**
 * "Book a time" under a Pool task or Next thing suggestion (owner, 10 Dec).
 * Today · Tomorrow · Pick day…, then Start, Length, Booked on the calendar.
 * Book it needs a Start; Just the day dates it with no clock time.
 */
export default function BookTimePane(p: {
  task: Task;
  workspace: Workspace;
  today: string;
  minute: number;
  readOnly: boolean;
  onBook: (choice: BookChoice) => boolean;
  onCancel: () => void;
}) {
  const tomorrow = shiftDays(p.today, 1);
  const [date, setDate] = useState(p.today);
  const [picking, setPicking] = useState(false);
  const [time, setTime] = useState("");
  const [length, setLength] = useState(defaultLength(p.task));
  const [fixed, setFixed] = useState(true);
  const [note, setNote] = useState("");
  const idBase = `book-${p.task.id}`;

  const choice: BookChoice = { date, time: time || null, minutes: length, fixed };
  const problem = bookProblem(choice, p.today, p.minute);
  const overlaps = useMemo(
    () => bookingOverlaps(p.workspace, p.task.id, date, time || null, length),
    [p.workspace, p.task.id, date, time, length]
  );
  const red = overlaps.some(o => o.fixed);

  const setHM = (h: number | null, m: number | null) => {
    const hh = h ?? Math.floor(length / 60);
    const mm = m ?? length % 60;
    setLength(Math.max(5, Math.min(1440, hh * 60 + mm)));
  };

  const book = () => {
    if (problem) return setNote(problem);
    if (!p.onBook(choice)) setNote("It was not saved. Check sync and try again.");
  };
  const justDay = () => {
    const dp = dayProblem(date, p.today);
    if (dp) return setNote(dp);
    if (!p.onBook({ ...choice, time: null, fixed: false })) setNote("It was not saved. Check sync and try again.");
  };

  return (
    <div className="book-pane" role="group" aria-label={`Book a time for ${p.task.title}`}>
      <div className="ts-chips">
        <button type="button" className={`ts-chip${!picking && date === p.today ? " on" : ""}`} aria-pressed={!picking && date === p.today} onClick={() => { setPicking(false); setDate(p.today); setNote(""); }}>
          Today
        </button>
        <button type="button" className={`ts-chip${!picking && date === tomorrow ? " on" : ""}`} aria-pressed={!picking && date === tomorrow} onClick={() => { setPicking(false); setDate(tomorrow); setNote(""); }}>
          Tomorrow
        </button>
        <button type="button" className={`ts-chip${picking ? " on" : ""}`} aria-pressed={picking} onClick={() => { setPicking(true); setNote(""); }}>
          Pick day…
        </button>
      </div>
      <div className="ts-when-fields">
        {picking && (
          <label htmlFor={`${idBase}-day`}>
            <span>Day</span>
            <input id={`${idBase}-day`} type="date" min={p.today} value={date} onChange={e => { setDate(e.target.value); setNote(""); }} />
          </label>
        )}
        <label htmlFor={`${idBase}-start`}>
          <span>Start</span>
          <input id={`${idBase}-start`} type="time" step={300} value={time} onChange={e => { setTime(e.target.value); setNote(""); }} />
        </label>
        <fieldset className="book-length">
          <legend>Length</legend>
          <span className="length-inputs">
            <input type="number" min={0} max={24} aria-label="Length, hours" value={Math.floor(length / 60)} onChange={e => setHM(e.target.value === "" ? 0 : Number(e.target.value), null)} />
            <span aria-hidden="true">h</span>
            <input type="number" min={0} max={59} step={5} aria-label="Length, minutes" value={length % 60} onChange={e => setHM(null, e.target.value === "" ? 0 : Number(e.target.value))} />
            <span aria-hidden="true">min</span>
          </span>
        </fieldset>
      </div>
      <label className="booked-switch">
        <span>Booked on the calendar</span>
        <input type="checkbox" role="switch" checked={fixed} onChange={e => setFixed(e.target.checked)} />
      </label>
      {overlaps.length > 0 && (
        <p className={`book-overlap${red ? " book-overlap--red" : ""}`}>{overlapText(overlaps)}</p>
      )}
      {note && <p className="book-note" role="status">{note}</p>}
      <div className="tp-actions">
        <button type="button" className="tp-btn" disabled={p.readOnly || !time} onClick={book}>Book it</button>
        <button type="button" className="tp-btn" disabled={p.readOnly} onClick={justDay}>Just the day</button>
        <button type="button" className="tp-link" onClick={p.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
