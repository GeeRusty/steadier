// Run BEFORE scripts/rollback.sh to a version older than asset photos
// (2026-12-10): the older version can't read Damage/Wear/Receipt entries,
// photo captions or dates taken, or photos on readings. This keeps every word
// (see downgradeAssetPhotos). Guarded write, backup in the same transaction.
//   docker compose exec app pnpm exec tsx scripts/downgrade-asset-photos.ts <userId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";
import { downgradeAssetPhotos } from "../client/src/domain/assetPhotos";
import { adelaideTimestamp } from "../shared/time";

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: downgrade-asset-photos.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const { changed } = downgradeAssetPhotos(stored.workspace, adelaideTimestamp());
  console.log(`${changed} entr${changed === 1 ? "y" : "ies"} to change.`);
  if (process.argv.includes("--dry") || !changed) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => {
    const result = downgradeAssetPhotos(workspace, adelaideTimestamp());
    return { workspace: result.workspace, summary: "Steadier: asset photo details folded into notes for a rollback", result: result.changed };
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
