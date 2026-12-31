/**
 * The block heads-up and wrap-up (31 Dec 2026), worked out from the day as
 * Today shows it. Read only, except Back to tray, which is the same Not now
 * as on the Calendar.
 */
import { blocksOf, dayBlocks, HEADS_UP_MIN_BLOCK, type DayBlock } from "./blocks";
import { dayList, type DayTask } from "./dayList";
import { withIcon } from "./taskIcon";
import { aidSettings } from "./timeAids";
import { clockAmPm, minutesToTime } from "./time";
import type { Task, Workspace } from "./types";
import { backToTray, setTaskZone, trayable } from "./zones";

export interface HeadsUp {
  /** Dismissed by this key; +10 min makes a new one. */
  key: string;
  text: string;
}

/** What starts next after `minute`: a block, or a booking outside any block. */
export function nextUp(workspace: Workspace, tasks: Task[], day: string, minute: number): { name: string; start: number } | null {
  for (const e of dayList(workspace, tasks, day, day, minute).ahead) {
    if (e.kind === "block") return { name: withIcon(e.block.block.icon, e.block.block.name), start: e.start };
    if (e.kind === "task" && !e.task.done) return { name: e.task.title, start: e.start };
  }
  return null;
}

/** "Planning ends in 10 min · next: Comwireit 6pm", inside the block's heads-up time. */
export function headsUpNow(workspace: Workspace, tasks: Task[], day: string, minute: number): HeadsUp | null {
  if (!aidSettings(workspace).headsUp) return null;
  const ending = dayBlocks(blocksOf(workspace), day)
    .filter(b => {
      const left = b.end - minute;
      return !b.done && b.start <= minute && left > 0 && left <= b.block.cues.headsUpMinutes && b.end - b.start >= HEADS_UP_MIN_BLOCK;
    })
    .sort((a, b) => a.end - b.end)[0];
  if (!ending) return null;
  const next = nextUp(workspace, tasks, day, minute);
  return {
    key: `${ending.block.id}|${day}|${ending.end}`,
    text: `${withIcon(ending.block.icon, ending.block.name)} ends in ${ending.end - minute} min${next ? ` · next: ${next.name} ${clockAmPm(minutesToTime(next.start))}` : ""}`,
  };
}

export interface WrapTask extends DayTask {
  /** Booked and repeating tasks have no tray to go back to. */
  tray: boolean;
}
export interface WrapUp {
  block: DayBlock;
  tasks: WrapTask[];
}

/**
 * Blocks that have ended today with tasks still open, latest first. A task
 * still running past the block's end isn't listed yet, nor one waiting in the
 * tray with no day: that one was never planned for today.
 */
export function wrapUps(workspace: Workspace, tasks: Task[], day: string, minute: number, leaveOut: string | null = null): WrapUp[] {
  if (!aidSettings(workspace).wrapUp) return [];
  const byId = new Map(tasks.map(t => [t.id, t]));
  // A focus timer on it, running or paused: it has its own card already.
  const focused = workspace.focus?.taskId;
  return dayList(workspace, tasks, day, day, minute)
    .past.flatMap(e => {
      if (e.kind !== "block" || (e.state !== "ended" && e.state !== "done")) return [];
      const open = e.tasks.flatMap(t => {
        const task = byId.get(t.taskId);
        if (!task || t.done || t.later || t.taskId === leaveOut || t.taskId === focused) return [];
        if (t.start === null ? !task.schedule.date : t.end! > minute) return [];
        return [{ ...t, tray: trayable(task) }];
      });
      return open.length ? [{ block: e.block, tasks: open }] : [];
    })
    .reverse();
}

/** Back to the tray of its own block, or of the one that just ended. Counts as Not now. */
export function wrapToTray(workspace: Workspace, taskId: string, blockId: string, day: string, at: string, eventId: string): Workspace {
  const zoned = {
    ...workspace,
    tasks: workspace.tasks.map(t => (t.id === taskId && !t.zoneId ? setTaskZone(t, blockId, at) : t)),
  };
  const next = backToTray(zoned, taskId, day, at, eventId);
  return next === zoned ? workspace : next;
}
