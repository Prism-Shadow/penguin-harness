/**
 * The installs under way in this process, by run id, so `DELETE …/plugins/installed/runs/:run`
 * can stop one (05 「安装从不卡住 › 中途取消」). A run is cancellable until it commits: from then
 * on — listing and re-assembly — it finishes whatever is asked. The table lives on `globalThis`:
 * a cancel answered by the routes of a newer generation (a hot swap) still finds an install the
 * older one started.
 */
import { randomUUID } from "node:crypto";
import { InstallCancelled } from "./install-cancel.js";

/** A run id as the request may name it: what a page or the CLI mints (a UUID fits). */
export const RUN_ID = /^[A-Za-z0-9_-]{8,64}$/;

export interface InstallRun {
  readonly id: string;
  readonly projectId: string;
  /** Aborted when the run is cancelled; the install's signal (install-cancel.ts). */
  readonly signal: AbortSignal;
  /** Past the commit point: a cancel is refused. */
  readonly committed: boolean;
}

interface Entry {
  run: InstallRun;
  controller: AbortController;
  committed: boolean;
}

const KEY = Symbol.for("@prismshadow/penguin-library-plugin#install-runs");
const table: Map<string, Entry> = ((globalThis as { [KEY]?: Map<string, Entry> })[KEY] ??= new Map<
  string,
  Entry
>());

/** Whether a run under `id` is under way: a request naming it again is refused. */
export function runTaken(id: string): boolean {
  return table.has(id);
}

/**
 * Registers a run under `id` — the caller has checked it ({@link RUN_ID}, {@link runTaken}) — or a
 * fresh one when none is given; end it with {@link endRun}.
 */
export function startRun(projectId: string, id?: string): InstallRun {
  const runId = id ?? randomUUID();
  const controller = new AbortController();
  const entry: Entry = {
    controller,
    committed: false,
    run: {
      id: runId,
      projectId,
      signal: controller.signal,
      get committed() {
        return entry.committed;
      },
    },
  };
  table.set(runId, entry);
  return entry.run;
}

/**
 * Marks a run past its commit point. Throws {@link InstallCancelled} when a cancel came first:
 * check and mark are one step, so a cancel is either honoured or refused, never lost.
 */
export function commitRun(run: InstallRun): void {
  const entry = table.get(run.id);
  if (entry === undefined || entry.run !== run) return;
  if (entry.controller.signal.aborted) throw new InstallCancelled();
  entry.committed = true;
}

/** What asking to cancel a run came to. */
export type CancelOutcome = "cancelling" | "committing" | "missing";

/** Cancels the run `id` of `projectId`, unless it has committed or is not (or no longer) running. */
export function cancelRun(projectId: string, id: string): CancelOutcome {
  const entry = table.get(id);
  if (entry === undefined || entry.run.projectId !== projectId) return "missing";
  if (entry.committed) return "committing";
  entry.controller.abort(new InstallCancelled());
  return "cancelling";
}

/** The run is over, one way or the other: it leaves the table. */
export function endRun(run: InstallRun): void {
  if (table.get(run.id)?.run === run) table.delete(run.id);
}
