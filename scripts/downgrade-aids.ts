// Run BEFORE scripts/rollback.sh to a version older than the time and starting
// aids (31 Dec 2026): older versions refuse a workspace with "aids", or a task
// with "icon" or "quiet". Takes them out with a guarded write; the server
// backup made in the same transaction keeps them.
//   docker compose exec app pnpm exec tsx scripts/downgrade-aids.ts <userId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";
import { downgradeAids } from "../client/src/domain/timeAids";

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: downgrade-aids.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const { changed } = downgradeAids(stored.workspace);
  console.log(`${changed} item${changed === 1 ? "" : "s"} to take out.`);
  if (process.argv.includes("--dry") || !changed) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => {
    const result = downgradeAids(workspace);
    return { workspace: result.workspace, summary: "Steadier: icons, quiet marks and time aids taken out for a rollback (kept in this backup)", result: result.changed };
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
