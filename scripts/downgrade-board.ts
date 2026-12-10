// Run BEFORE scripts/rollback.sh to a version older than the Pillars board
// (2026-12-10): older versions refuse the "also" mark on links. A second home
// stays as an ordinary link. Guarded write, backup in the same transaction.
//   docker compose exec app pnpm exec tsx scripts/downgrade-board.ts <userId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";
import { dropAlsoMarks } from "../client/src/domain/pillarBoard";
import { adelaideTimestamp } from "../shared/time";

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: downgrade-board.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const { changed } = dropAlsoMarks(stored.workspace);
  console.log(`${changed} link${changed === 1 ? "" : "s"} to change.`);
  if (process.argv.includes("--dry") || !changed) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => {
    const result = dropAlsoMarks(workspace);
    return { workspace: result.workspace, summary: "Steadier: "also" marks dropped for a rollback", result: result.changed };
  });
  console.log(`Saved revision ${applied.revision}.`);
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
