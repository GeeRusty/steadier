// Run BEFORE scripts/rollback.sh to a version older than Blocks (2026-12-24):
// older versions refuse a workspace with a "blocks" key. This takes the key
// out with a guarded write, so the server backup taken in the same
// transaction keeps every block and note (restore it after rolling forward).
// It also prints the blocks as JSON, to keep a copy:
//   docker compose exec -T app pnpm exec tsx scripts/downgrade-blocks.ts <userId> [--dry] > ~/backups/blocks-copy.json
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: downgrade-blocks.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const blocks = stored.workspace.blocks;
  console.error(blocks ? `${blocks.blocks.length} blocks, ${blocks.notes.length} notes to take out.` : "No blocks: nothing to do.");
  if (!blocks) return;
  console.log(JSON.stringify(blocks, null, 2));
  if (process.argv.includes("--dry")) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => {
    const next = { ...workspace };
    delete next.blocks;
    return { workspace: next, summary: "Steadier: blocks taken out for a rollback (kept in this backup)", result: null };
  });
  console.error(`Saved revision ${applied.revision}.`);
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
