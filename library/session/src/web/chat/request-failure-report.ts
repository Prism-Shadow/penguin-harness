/**
 * The report of a failed model request, with what a maintainer needs to tell a provider's outage
 * from a fault of ours. It ends with the provider's message, redacted but for the request's id. The
 * Workspace is left out, and a Session on another machine names that one's system.
 */
import type { ErrorReport, ReportFact } from "@prismshadow/penguin-web/internal";
import type { LockedSettings } from "./failure-help";
import { httpStatusOf, requestIdOf } from "./provider-error";

/** Where the failed request stands: a retry's phases, the end of the run, a hand-off after it. */
export type RequestFailurePhase = "waiting" | "trying" | "retried" | "gaveUp" | "fatal" | "handoff";

export interface RequestFailure {
  phase: RequestFailurePhase;
  /** Requests made so far, the first included (request_end.attempt; 1 when unrecorded). */
  attempt: number;
  /** request_end.status: `retryable`, `fatal`, or an old Trace's finer spelling. */
  status: string;
  /** request_end.error_code. */
  errorCode?: string;
  /** request_end.error_message: the provider's own words. */
  message?: string;
  /** The model the request went to. */
  model?: { provider: string; modelId: string };
  /** The model the conversation went on to since (failure-help.ts). */
  switchedTo?: { provider: string; modelId: string };
  /** What the person who reads it may not change (failure-help.ts). */
  locked?: LockedSettings;
  /** When the request ended (epoch ms). */
  atMs?: number;
}

/** The one press that helps with a failure, said and done by whoever shows it. */
export interface FailurePress {
  label: string;
  onClick: () => void;
}

/** Where the request ran, beyond what the app's own environment says. */
export interface RequestFailurePlace {
  /** The Session's Workspace path, kept out of the report. */
  workspace?: string | null;
  /** The Session runs on another machine: its OS and version, when known. */
  remote?: { os: string | null; version: string | null } | null;
  /** The dialog's own title, lead and main button (a provider's failure is rarely the app's defect). */
  dialog?: ErrorReport["dialog"];
}

/** What happened, in one line. */
function happened(f: RequestFailure): string {
  const n = f.attempt;
  const of = `attempt ${n} failed`;
  switch (f.phase) {
    case "waiting":
      return `${of}, waiting to send attempt ${n + 1}`;
    case "trying":
      return `${of}, sending attempt ${n + 1}`;
    case "retried":
      return `${of}, attempt ${n + 1} was sent`;
    case "gaveUp":
      return `${n} ${n === 1 ? "attempt" : "attempts"} failed, and the run ended`;
    case "fatal":
      return `an error no retry can fix ended the run${n > 1 ? ` at attempt ${n}` : ""}`;
    case "handoff":
      return "the provider refused the request, and the conversation continued in a new context from a Trace hand-off note";
  }
}

export function requestFailureReport(
  f: RequestFailure,
  place: RequestFailurePlace = {},
): ErrorReport {
  const http = httpStatusOf(f.message);
  const id = requestIdOf(f.message);
  const facts: [string, string | null][] = [
    ["What happened", happened(f)],
    ["Error code", `${f.errorCode ?? "none"} (status ${f.status})`],
    ["HTTP status", http === null ? null : String(http)],
    ["Provider", f.model?.provider ?? null],
    ["Model", f.model?.modelId ?? null],
    ["Request ID", id],
    [
      "Time (UTC)",
      f.atMs === undefined ? null : new Date(f.atMs).toISOString().replace(/\.\d+Z$/, "Z"),
    ],
  ];
  const model = f.model ? ` (${f.model.provider} / ${f.model.modelId})` : "";
  return {
    heading: "PenguinHarness model request failure",
    title: `Model request failed: ${f.errorCode ?? f.status}${http === null ? "" : `, HTTP ${http}`}${model}`,
    intro: "A model request failed in a conversation.",
    facts: facts.filter((fact): fact is [string, string] => fact[1] !== null) as ReportFact[],
    output: {
      label: "Provider message",
      text: f.message ?? null,
      missing: "(the provider sent no message)",
    },
    ...(id !== null ? { keep: [id] } : {}),
    ...(place.workspace ? { privatePaths: [place.workspace] } : {}),
    ...(place.remote
      ? { environment: { os: place.remote.os, remote: { version: place.remote.version } } }
      : {}),
    ...(place.dialog !== undefined ? { dialog: place.dialog } : {}),
  };
}
