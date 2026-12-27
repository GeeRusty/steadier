// Run BEFORE scripts/rollback.sh to a version older than Zones (3eb6f48,
// 2026-12-27): older versions refuse a task with "zoneId" or blocks with
// "trayEvents". This takes both out with a guarded write; the server backup
// taken in the same transaction keeps them (restore it after rolling forward).
//   docker compose exec -T app pnpm exec tsx scripts/downgrade-zones.ts <userId> [--dry]
import { applyGuardedChange } from "../server/steadier/changes";
import { createProductionRepository } from "../server/steadier/repository";

async function main() {
  const userId = Number(process.argv[2]);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Usage: downgrade-zones.ts <userId> [--dry]");
  const repo = createProductionRepository();
  const stored = await repo.readWorkspace(userId);
  if (!stored) throw new Error("No workspace for that user.");
  const zoned = stored.workspace.tasks.filter(t => t.zoneId).length;
  const events = stored.workspace.blocks?.trayEvents?.length ?? 0;
  console.error(`${zoned} tasks with a zone, ${events} tray events to take out.`);
  if ((!zoned && !stored.workspace.blocks?.trayEvents) || process.argv.includes("--dry")) return;
  const applied = await applyGuardedChange(repo, userId, "owner", workspace => {
    const tasks = workspace.tasks.map(t => {
      if (!t.zoneId) return t;
      const { zoneId: _z, ...rest } = t;
      return rest;
    });
    const next = { ...workspace, tasks };
    if (next.blocks?.trayEvents) {
      const { trayEvents: _e, ...blocks } = next.blocks;
      next.blocks = blocks;
    }
    return { workspace: next, summary: "Steadier: zones taken out for a rollback (kept in this backup)", result: null };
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
