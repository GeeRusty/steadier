// One-off, owner-approved 2026-12-28 ("nothing optional holds a task up"):
//  1. Mark open tasks captured as "not an action yet" as actions.
//  2. Clear review dates on open tasks (they came from the old automatic
//     7-day review; the owner sets their own from now on).
//  3. Delete the two test tasks, by exact title.
// One guarded write; the server backs up the workspace in the same step.
//   docker compose exec -T app pnpm exec tsx scripts/fix-holds-2026-12-28.ts <userId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";
import { removeTaskAndReleaseChildren } from "../client/src/domain/subtasks";
import { clearNextThingForTask } from "../client/src/domain/nextThing";
import { isOpenTask } from "../client/src/domain/taskCard";
import type { Task, Workspace } from "../client/src/domain/types";

const TEST_TITLES = ["TEST BLOCKS VIEW TO 9AM", "tomorrow at 5:00pm"];
const STAMP = "2026-12-28T12:00:00+10:30";

function plan(w: Workspace) {
  const doomed = w.tasks.filter(t => TEST_TITLES.includes(t.title) && isOpenTask(t));
  const doomedIds = new Set(doomed.map(t => t.id));
  const rest = w.tasks.filter(t => !doomedIds.has(t.id));
  const actions = rest.filter(t => isOpenTask(t) && t.actionConfirmed === false);
  const reviews = rest.filter(t => isOpenTask(t) && t.reviewDate);
  return { doomed, actions, reviews };
}

function apply(w: Workspace, stamp: string): Workspace {
  const { doomed, actions, reviews } = plan(w);
  const actionIds = new Set(actions.map(t => t.id));
  const reviewIds = new Set(reviews.map(t => t.id));
  let next: Workspace = {
    ...w,
    tasks: w.tasks.map((t): Task => {
      if (!actionIds.has(t.id) && !reviewIds.has(t.id)) return t;
      const lines: string[] = [];
      let out = t;
      if (actionIds.has(t.id)) {
        out = { ...out, actionConfirmed: true };
        lines.push("Marked as an action (the Action mark was retired).");
      }
      if (reviewIds.has(t.id)) {
        out = { ...out, reviewDate: null };
        lines.push("Automatic review date cleared.");
      }
      return { ...out, updatedAt: stamp, history: [...out.history, ...lines.map(text => ({ at: stamp, text }))].slice(-1000) };
    }),
  };
  for (const t of doomed) {
    const result = removeTaskAndReleaseChildren(next.tasks, t.id, stamp);
    next = clearNextThingForTask(
      {
        ...next,
        tasks: result.tasks,
        focus: next.focus?.taskId === t.id ? null : next.focus,
        intention: next.intention?.taskId === t.id ? { ...next.intention, taskId: null } : next.intention,
      },
      t.id
    );
  }
  return next;
}

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: fix-holds-2026-12-28.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const p = plan(stored.workspace);
  console.error(`Delete ${p.doomed.length}: ${p.doomed.map(t => t.title).join(" | ")}`);
  console.error(`Mark as action ${p.actions.length}: ${p.actions.map(t => t.title).join(" | ")}`);
  console.error(`Clear review ${p.reviews.length}: ${p.reviews.map(t => t.title).join(" | ")}`);
  if (process.argv.includes("--dry")) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => ({
    workspace: apply(workspace, STAMP),
    summary: "Steadier: owner-approved tidy (actions marked, automatic reviews cleared, 2 test tasks deleted)",
    result: null,
  }));
  console.error(`Saved revision ${applied.revision}.`);
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
