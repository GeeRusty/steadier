/** Optional icons on blocks and tasks (31 Dec 2026): pick once, shown wherever the title is. */
import type { Task, Workspace } from "./types";

export const TASK_ICON_LIMIT = 16;
/** Word pictures for blocks and tasks. They carry no meaning of their own. */
export const ICONS: readonly string[] = [
  "💼", "🚗", "🏠", "🛋️", "🍽️", "🏃", "📚", "🛠️", "🧹", "🌙", "☕", "🎧",
  "🚲", "🪣", "💻", "📞", "✉️", "🧾", "🛒", "🎨", "🪜", "🌱", "🐕", "💊",
];

/** "🚲 Service the bike" */
export function withIcon(icon: string | null | undefined, words: string): string {
  return icon ? `${icon} ${words}` : words;
}
export const iconTitle = (task: Pick<Task, "title" | "icon">): string => withIcon(task.icon, task.title);

export function setTaskIcon(task: Task, icon: string | null, at: string): Task {
  if ((task.icon ?? null) === icon) return task;
  const { icon: _old, ...rest } = task;
  return { ...rest, ...(icon ? { icon } : {}), updatedAt: at };
}

/** The picker's order: ones you already use first, then the rest. */
export function iconChoices(workspace: Pick<Workspace, "tasks" | "blocks">): string[] {
  const used = [...(workspace.blocks?.blocks ?? []).filter(b => !b.retiredAt).map(b => b.icon), ...workspace.tasks.map(t => t.icon)];
  return [...new Set([...used.filter((i): i is string => !!i), ...ICONS])];
}

