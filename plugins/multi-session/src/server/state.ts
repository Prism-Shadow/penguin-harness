/** Where a worker stands, from what is on record. Pure; every read is in workers.ts. */
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { ReportKind, WorkerState } from "../types.js";

/** How the last Task of a Session ended, by its own Trace. */
export type Ending =
  | { kind: "completed" }
  /** A person stopped it. */
  | { kind: "stopped" }
  /** The server went down, or was restarted, while it ran. */
  | { kind: "cut_off" }
  | { kind: "failed"; message?: string };

export interface WorkerReport {
  kind: ReportKind;
  text: string;
  at: string;
}

export interface WorkerFacts {
  /** A Task runs, or background work it started still owes a result. */
  running: boolean;
  approvals: number;
  /** When its last Task began; absent when it never ran. */
  beganAt?: string;
  endedAt?: string;
  ending?: Ending;
  /** When the last message to it arrived. */
  turnAt?: string;
  report?: WorkerReport;
  /** When the user ticked it off. */
  checkedAt?: string;
}

export interface Standing {
  state: WorkerState;
  line?: string;
  at?: string;
}

/** ISO stamps of one clock; a missing one is earlier than any. */
const since = (stamp: string | undefined, from: string | undefined): boolean =>
  stamp !== undefined && (from === undefined || Date.parse(stamp) >= Date.parse(from));

export function standing(facts: WorkerFacts): Standing {
  const { beganAt, endedAt, ending } = facts;
  const at = (stamp: string | undefined) => (stamp !== undefined ? { at: stamp } : {});
  if (facts.approvals > 0) return { state: "approval", ...at(beganAt) };
  if (facts.running) return { state: "working", ...at(facts.turnAt ?? beganAt) };
  if (beganAt === undefined) return { state: "new" };
  const ended = endedOn(facts);
  if (since(facts.checkedAt, endedAt ?? beganAt) && ended.state !== "stopped") {
    return { ...ended, state: "checked", ...at(facts.checkedAt) };
  }
  return { ...ended, ...at(ending?.kind === "completed" ? (ended.at ?? endedAt) : endedAt) };
}

/** What came of a run that is over: a stop first, then the worker's own word, then the record. */
function endedOn({ beganAt, ending, turnAt, report }: WorkerFacts): Standing {
  if (ending?.kind === "stopped") return { state: "stopped" };
  if (report !== undefined && since(report.at, turnAt ?? beganAt)) {
    return { state: report.kind, line: report.text, at: report.at };
  }
  if (ending?.kind === "cut_off") return { state: "cut_off" };
  if (ending?.kind === "failed") {
    return { state: "failed", ...(ending.message !== undefined ? { line: ending.message } : {}) };
  }
  return { state: "unreported" };
}

/** How the Task these records end with ended. Records of a subagent's own Session are skipped. */
export function endingOf(records: readonly AmspRecord[]): Ending {
  let last: { status?: string; error_message?: string } | undefined;
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    if (record.origin !== undefined && record.origin.length > 0) continue;
    const p = record.payload as {
      type?: string;
      status?: string;
      error_code?: string;
      error_message?: string;
      reason?: string | null;
    };
    if (p.type === "task_begin") break;
    if (p.type === "abort") {
      if (p.error_code === "server_shutdown") return { kind: "cut_off" };
      if (p.error_code === "max_turns") return failed(p.error_message);
      return { kind: "stopped" };
    }
    if (p.type === "request_end") last ??= p;
  }
  return last === undefined || last.status === "completed"
    ? { kind: "completed" }
    : failed(last.error_message);
}

const failed = (message: string | undefined): Ending => ({
  kind: "failed",
  ...(message !== undefined && message !== "" ? { message: oneLine(message, 200) } : {}),
});

/** Text on one line, cut at `max` characters. */
export function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  const chars = [...line];
  return chars.length <= max ? line : `${chars.slice(0, max - 1).join("")}…`;
}
