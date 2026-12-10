// One-off (2026-12-10, owner-approved): remove screen text that was pasted
// into the start of a map item's description ("Compass map / Save changes /
// Read aloud / Value Goal"). Only those whole leading lines go; the owner's
// own words stay exactly as written. Guarded write (backup in the same
// transaction); the item's history gets "Edited."
//   docker compose exec app pnpm exec tsx scripts/clean-goal-description.ts <userId> <goalId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";
import { editGoal } from "../client/src/domain/goals";
import { adelaideTimestamp } from "../shared/time";

const SCREEN_LINES = new Set(["Compass map", "Save changes", "Read aloud", "Value Goal", "Pillar", "Goal Outcome", "What it means (optional)"]);

export function withoutPastedScreenText(text: string): string {
  const lines = text.split("\n");
  while (lines.length && SCREEN_LINES.has(lines[0].trim())) lines.shift();
  return lines.join("\n").trim();
}

async function main() {
  const userId = Number(process.argv[2]);
  const goalId = process.argv[3];
  const dry = process.argv.includes("--dry");
  if (!Number.isSafeInteger(userId) || userId <= 0 || !goalId) throw new Error("Usage: clean-goal-description.ts <userId> <goalId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  const goal = stored?.workspace.goals?.find(g => g.id === goalId);
  if (!goal) throw new Error("No such map item.");
  const after = withoutPastedScreenText(goal.description);
  console.log(`BEFORE (${goal.title}):\n${JSON.stringify(goal.description)}\nAFTER:\n${JSON.stringify(after)}`);
  if (after === goal.description) return console.log("Nothing to clean.");
  if (dry) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => ({
    workspace: editGoal(workspace, goalId, { description: after }, adelaideTimestamp()),
    summary: `Steadier: pasted screen text removed from “${goal.title}”`,
    result: 1,
  }));
  console.log(`Saved revision ${applied.revision}.`);
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
