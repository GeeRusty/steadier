import React, { type PointerEvent as ReactPointerEvent } from "react";
import type { CalendarDay } from "../../domain/calendarModel";
import { weeksEntries, type TrayEntry } from "../../domain/calendarWeeks";
import type { UpkeepItem } from "../../domain/assets";
import { friendlyDate } from "../../domain/quickParse";
import type { Task, Workspace } from "../../domain/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Lift = { taskId?: string; upkeep?: UpkeepItem; title: string; from: string | null };

export interface WeeksBlock {
  key: string;
  /** A month's name above its grid (Month view); none for Weeks. */
  title: string | null;
  /** "2026-12": days outside it are dimmed (Month view). */
  month: string | null;
  days: CalendarDay[];
}

interface Props {
  blocks: WeeksBlock[];
  /** Rows of weeks on screen at once: sets how tall each box is. */
  rows: number;
  /** The switch above the grid (1–8 weeks, or This month / This & next / Last & this). */
  controls: React.ReactNode;
  /** Two months side by side on a wide screen. */
  sideBySide?: boolean;
  today: string;
  workspace: Workspace;
  taskById: Map<string, Task>;
  tray: TrayEntry[];
  readOnly: boolean;
  drag: { taskId?: string; upkeep?: UpkeepItem; over: string | null; from: string | null } | null;
  onOpenDay: (date: string) => void;
  onOpenTask: (taskId: string) => void;
  onOpenProject: (projectId: string) => void;
  onOpenUpkeep: (item: UpkeepItem) => void;
  onPressStart: (event: ReactPointerEvent, lift: Lift) => void;
  onPressMove: (event: ReactPointerEvent) => void;
  onPressEnd: (event: ReactPointerEvent) => void;
  onPressCancel: () => void;
}

/** How many lines fit in a day box before "+N more". */
function linesFor(rows: number, narrow: boolean): number {
  if (narrow) return rows <= 1 ? 8 : rows === 2 ? 4 : rows === 3 ? 3 : 2;
  return rows <= 1 ? 10 : rows === 2 ? 6 : rows === 3 ? 5 : rows <= 5 ? 4 : 3;
}

function dayLabel(date: string, first: boolean): string {
  const d = Number(date.slice(8));
  return first || d === 1 ? `${d} ${MONTHS[Number(date.slice(5, 7)) - 1]}` : String(d);
}

/**
 * Calendar › Weeks: this week on top plus the next 1–3. Each day is a box
 * (no hours). Long press flexible work, or something in the tray, and carry
 * it to a day. Bookings and obligations stay put here.
 */
export default function WeeksView(p: Props) {
  const narrow = typeof window !== "undefined" && window.innerWidth < 760;
  const lines = linesFor(p.rows, narrow);
  const firstShown = p.blocks[0]?.days[0]?.date ?? p.today;
  const press = (lift: Lift) => ({
    onPointerDown: (e: ReactPointerEvent) => p.onPressStart(e, lift),
    onPointerMove: p.onPressMove,
    onPointerUp: p.onPressEnd,
    onPointerCancel: p.onPressCancel,
    onContextMenu: (e: React.MouseEvent) => {
      if (!p.readOnly) e.preventDefault();
    },
  });
  const lifted = (taskId?: string, upkeep?: UpkeepItem) =>
    !!p.drag && ((taskId && p.drag.taskId === taskId) || (upkeep && p.drag.upkeep?.key === upkeep.key));
  const size = p.rows <= 1 ? 1 : p.rows === 2 ? 2 : p.rows === 3 ? 3 : p.rows === 4 ? 4 : p.rows <= 6 ? 5 : 6;

  return (
    <div className={`weeks-view weeks-${size}${p.sideBySide ? " weeks-pair" : ""}`}>
      <div className="weeks-controls">{p.controls}</div>
      <div className="weeks-body">
        <div className="weeks-blocks">
        {p.blocks.map(block => {
          const rows: CalendarDay[][] = [];
          for (let i = 0; i < block.days.length; i += 7) rows.push(block.days.slice(i, i + 7));
          const first = block.days[0]?.date ?? p.today;
          return (
        <div key={block.key} className="weeks-grid" role="grid" aria-label={block.title ?? `${rows.length} week${rows.length === 1 ? "" : "s"} from ${friendlyDate(first, p.today)}`}>
          {block.title && <h3 className="weeks-month-title">{block.title}</h3>}
          <div className="weeks-head" role="row">
            {WEEKDAYS.map(d => (
              <span key={d} role="columnheader">{d}</span>
            ))}
          </div>
          {rows.map((week, w) => (
            <div key={week[0].date} className="weeks-row" role="row">
              {week.map((day, d) => {
                const outside = !!block.month && !day.date.startsWith(block.month);
                const entries = outside ? [] : weeksEntries(day, p.workspace, p.taskById, block.month ? first : firstShown);
                const shown = entries.slice(0, lines);
                const more = entries.length - shown.length;
                const over = p.drag?.over === day.date && p.drag.over !== p.drag.from;
                return (
                  <div
                    key={day.date}
                    role="gridcell"
                    data-date={outside ? undefined : day.date}
                    className={`weeks-day${day.date === p.today ? " today" : ""}${day.date < p.today ? " past" : ""}${outside ? " outside" : ""}${over ? " drop-target" : ""}${p.drag && !outside ? " dropping" : ""}`}
                    onClick={() => {
                      if (!outside) p.onOpenDay(day.date);
                    }}
                  >
                    {outside ? (
                      <span className="weeks-date" aria-hidden="true">{Number(day.date.slice(8))}</span>
                    ) : (
                    <button
                      type="button"
                      className="weeks-date"
                      aria-label={`Open ${friendlyDate(day.date, p.today)} in Day view`}
                      onClick={e => {
                        e.stopPropagation();
                        p.onOpenDay(day.date);
                      }}
                    >
                      {block.month ? String(Number(day.date.slice(8))) : dayLabel(day.date, w === 0 && d === 0)}
                    </button>
                    )}
                    {shown.map(entry => (
                      <button
                        key={entry.key}
                        type="button"
                        className={`weeks-item${entry.green ? " imp" : ""}${entry.clash ? " clash" : ""}${entry.done ? " done" : ""}${entry.quiet ? " quiet" : ""}${entry.movable ? " movable" : ""}${lifted(entry.taskId) ? " lifted" : ""}`}
                        title={entry.title}
                        onClick={e => {
                          e.stopPropagation();
                          if (entry.taskId) p.onOpenTask(entry.taskId);
                          else if (entry.projectId) p.onOpenProject(entry.projectId);
                          else p.onOpenDay(day.date);
                        }}
                        {...(entry.movable && entry.taskId ? press({ taskId: entry.taskId, title: entry.title, from: day.date }) : {})}
                      >
                        {entry.time && <span className="weeks-time">{entry.time}</span>}
                        <span className="weeks-title">{entry.title}</span>
                      </button>
                    ))}
                    {more > 0 && (
                      <button
                        type="button"
                        className="weeks-more"
                        aria-label={`Show ${more} more for ${friendlyDate(day.date, p.today)} in Day view`}
                        onClick={e => {
                          e.stopPropagation();
                          p.onOpenDay(day.date);
                        }}
                      >
                        +{more} more
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
          );
        })}
        </div>
        {p.tray.length > 0 && (
          <section className="weeks-tray" aria-label="Not on a day yet">
            <div className="weeks-tray-head">
              <h3>Not on a day yet</h3>
              {!p.readOnly && <span>Hold and drag onto a day</span>}
            </div>
            <div className="weeks-tray-items">
              {p.tray.map(item => (
                <button
                  key={item.key}
                  type="button"
                  className={`weeks-tray-item${lifted(item.taskId, item.upkeep) ? " lifted" : ""}`}
                  onClick={() => {
                    if (item.taskId) p.onOpenTask(item.taskId);
                    else if (item.upkeep) p.onOpenUpkeep(item.upkeep);
                  }}
                  {...press({ taskId: item.taskId, upkeep: item.taskId ? undefined : item.upkeep, title: item.title, from: null })}
                >
                  <span>{item.title}</span>
                  {item.note && <span className="weeks-tray-note">{item.note}</span>}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
