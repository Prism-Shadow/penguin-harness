/**
 * What `penguin backup` prints: a saved backup's counts and what it left out, a restore's plan,
 * and its result with what is left to the person. Display names, not ids, wherever the backup
 * names them.
 */
import type { RestoreResult, ScannedBackup } from "../restore-driver.js";
import { isNewerVersion } from "../format/format.js";
import { summarizePlan } from "../plan-summary.js";
import type { BackupSummary, RestorePlan } from "../types.js";
import type { BackupMessages } from "./backup.messages.js";

export function formatSize(bytes: number): string {
  const n = Number.isFinite(bytes) ? Math.max(0, Math.round(bytes)) : 0;
  if (n < 1000) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n / 1024;
  let unit = 0;
  while (unit < units.length - 1 && Number(value.toFixed(1)) >= 1000) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1).replace(/\.0$/, "")} ${units[unit]}`;
}

/** The lines after a download: its counts, and what the summary says it left out. */
export function renderSaved(
  file: string,
  bytes: number,
  summary: BackupSummary,
  t: BackupMessages,
): string {
  const b = t.backup;
  const lines = [b.saved(file, formatSize(bytes)), b.counts(summary.counts)];
  if (summary.leftOut.length > 0) {
    lines.push(b.leftOutHead);
    for (const item of summary.leftOut) {
      const what = [item.projectId, item.agentId].filter((s) => s !== undefined).join("/");
      lines.push(b.leftOut(what === "" ? b.parts[item.part] : what, item.reason));
    }
  }
  return `${lines.filter((l) => l !== "").join("\n")}\n`;
}

const reasonText = (t: BackupMessages, reason: string) => t.backup.reasons[reason] ?? reason;

export function renderPlan(
  scanned: ScannedBackup,
  plan: RestorePlan,
  appVersion: string,
  t: BackupMessages,
): string {
  const b = t.backup;
  const { manifest } = scanned;
  const lines = [b.madeBy(manifest.createdAt, manifest.app.version, manifest.source.os)];
  if (isNewerVersion(manifest.app.version, appVersion)) {
    lines.push(b.newerVersion(manifest.app.version));
  }
  for (const part of summarizePlan(scanned, plan)) {
    lines.push(b.planLine(part.part, part.add, part.here, part.skipped.length));
    for (const item of part.skipped)
      lines.push(b.skippedLine(item.name, reasonText(t, item.reason)));
  }
  return `${lines.join("\n")}\n`;
}

export function renderResult(
  result: RestoreResult,
  names: { project: (id: string) => string; agent: (projectId: string, agentId: string) => string },
  t: BackupMessages,
): string {
  const b = t.backup;
  const lines = [b.restored(result.added)];
  if (result.replaced.projects + result.replaced.agents > 0) {
    lines.push(b.replacedLine(result.replaced.projects, result.replaced.agents));
  }
  if (result.sessionsPresent > 0) lines.push(b.alreadyHere(result.sessionsPresent));
  if (result.added.sessions > 0) lines.push(b.archivedNote);
  if (result.todo.length > 0) {
    lines.push(b.todoHead);
    for (const todo of result.todo) {
      if (todo.kind === "api_keys")
        lines.push(b.todoKeys(names.project(todo.projectId), todo.keys));
      else if (todo.kind === "default_workspace")
        lines.push(b.todoWorkspace(names.project(todo.projectId)));
      else if (todo.kind === "vault") {
        lines.push(b.todoVault(names.agent(todo.projectId, todo.agentId), todo.keys));
      } else lines.push(b.todoSchedules(names.agent(todo.projectId, todo.agentId), todo.count));
    }
  }
  if (result.failures.length > 0) {
    lines.push(b.failuresHead);
    for (const f of result.failures) lines.push(b.failureLine(f.name, f.message));
  }
  if (result.stopped) lines.push(b.stopped);
  return `${lines.join("\n")}\n`;
}
