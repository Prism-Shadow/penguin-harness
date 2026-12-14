/**
 * Changes the running server makes to the restore report (`<root>/restore-report.json`, written
 * by the restore, core's data-root-restore/report.ts): the outcome of reinstalling the plugins
 * (plugins.ts) and the person's dismissal on the Settings page (routes.ts). Each is a read, a
 * change and an atomic write; they are queued per data root, so one cannot write over the other.
 */
import path from "node:path";
import {
  readRestoreReport,
  writeRestoreReport,
  type RestoreReport,
} from "@prismshadow/penguin-core";

const queues = new Map<string, Promise<unknown>>();

/**
 * Applies `change` to the report of the last restore into `root` and writes it back; answers
 * the report as written, or null when there is none (nothing is written then).
 */
export function updateRestoreReport(
  root: string,
  change: (report: RestoreReport) => void,
): Promise<RestoreReport | null> {
  const key = path.resolve(root);
  // The queue holds settled promises only: an update that failed fails its own caller, and the
  // next one still runs.
  const run = (queues.get(key) ?? Promise.resolve()).then(async () => {
    const report = await readRestoreReport(key);
    if (report === null) return null;
    change(report);
    await writeRestoreReport(key, report);
    return report;
  });
  const settled = run.catch(() => null);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return run;
}
