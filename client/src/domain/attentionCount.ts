/**
 * The counts behind "Needs attention", shared by the app (Home) and the home
 * screen widget so the two can never disagree. Read only.
 */
import { attention } from "./engine";
import { linkCheckCount } from "./linkCheck";
import { orphanReport } from "./orphans";
import { reviewStatus } from "./review";
import { notReadyTasks } from "./taskCard";
import { pastDueOffToday, todayPlan, todayTaskIds } from "./todayPlan";
import { upkeepDue } from "./assets";
import type { Task, Workspace } from "./types";

export type AttentionKey = "review" | "linkcheck" | "weekly" | "sort" | "unplaced" | "upkeep" | "pastdue" | "claude";

export function attentionCounts(
  workspace: Workspace,
  tasks: Task[],
  date: string,
  minute: number,
  pendingDeletes: number
): Record<AttentionKey, number> {
  const onToday = todayTaskIds(todayPlan(workspace, tasks, date, minute));
  return {
    review: attention(tasks, { now: date }).reviewDue.length,
    linkcheck: linkCheckCount(workspace),
    weekly: reviewStatus(workspace, date).due ? 1 : 0,
    sort: notReadyTasks(tasks).length,
    unplaced: orphanReport(tasks).count,
    upkeep: upkeepDue(workspace, date).length,
    pastdue: pastDueOffToday(tasks, date, onToday).length,
    claude: pendingDeletes,
  };
}

export function attentionTotal(counts: Record<AttentionKey, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}
