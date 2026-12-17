/**
 * A restore's plan as the dialog and the CLI show it: per part, how many items would be restored,
 * how many are already here, and the skipped ones by display name with why. Conversations are
 * counted one by one; the other parts by item.
 */
import type { ScannedBackup } from "./restore-driver.js";
import type { BackupPart, RestorePlan } from "./types.js";
import { BACKUP_PARTS } from "./types.js";

export interface PartPlanSummary {
  part: BackupPart;
  add: number;
  here: number;
  skipped: Array<{ name: string; reason: string }>;
}

export function summarizePlan(scanned: ScannedBackup, plan: RestorePlan): PartPlanSummary[] {
  const agentName = (projectId: string, agentId: string) =>
    scanned.request.agents?.find((a) => a.projectId === projectId && a.agentId === agentId)?.name ??
    agentId;
  const items = (list: ReadonlyArray<{ name: string; action: string; reason?: string }>) => ({
    add: list.filter((i) => i.action === "add").length,
    here: list.filter((i) => i.action === "replace").length,
    skipped: list
      .filter((i) => i.action === "skip")
      .map((i) => ({ name: i.name, reason: i.reason ?? "skipped" })),
  });
  const summaries: Record<BackupPart, Omit<PartPlanSummary, "part">> = {
    projects: items(plan.projects ?? []),
    plugins: items(plan.plugins ?? []),
    "agent-state": items(plan.agents ?? []),
    traces: (() => {
      let add = 0;
      let here = 0;
      const skipped: PartPlanSummary["skipped"] = [];
      for (const t of plan.traces ?? []) {
        const sent = scanned.request.traces?.find(
          (r) => r.projectId === t.projectId && r.agentId === t.agentId,
        );
        if (t.action === "skip") {
          skipped.push({ name: agentName(t.projectId, t.agentId), reason: t.reason ?? "skipped" });
          continue;
        }
        add += (sent?.sessions.length ?? 0) - t.present.length;
        here += t.present.length;
      }
      return { add, here, skipped };
    })(),
  };
  return BACKUP_PARTS.filter((p) => scanned.parts.includes(p)).map((part) => ({
    part,
    ...summaries[part],
  }));
}

/** Whether a restore would change anything, Replace chosen or not. */
export function restoresAnything(summary: readonly PartPlanSummary[], replace: boolean): boolean {
  return summary.some((s) => s.add > 0 || (replace && s.part !== "traces" && s.here > 0));
}
