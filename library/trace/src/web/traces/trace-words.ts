/** How a call ended and what was decided on it, in the reader's language: the same on its bar and on its row. */
import { S } from "@prismshadow/penguin-web/internal";

/** An `approval_decision`, by its recorded name. */
export function decisionWord(decision: unknown): string {
  switch (decision) {
    case "allow":
      return S.chat.approved;
    case "deny":
      return S.chat.denied;
    case "forbidden":
      return S.chat.deniedByRule;
    default:
      return String(decision ?? "");
  }
}

/** A run that failed: one that was refused or stopped did not. */
export const runFailed = (status: string | undefined, decision?: string): boolean =>
  status !== undefined &&
  status !== "completed" &&
  status !== "aborted" &&
  decision !== "deny" &&
  decision !== "forbidden";

/** What a run's bar says beyond its time; empty for one that is done or still runs. */
export function runWord(status: string | undefined, decision?: string): string {
  if (decision === "deny" || decision === "forbidden") return decisionWord(decision);
  if (status === undefined || status === "completed") return "";
  // The recorded name says more than "failed": a timeout, an error.
  return status === "aborted" ? S.chat.workStopped : `${S.chat.workStepsFailed} · ${status}`;
}
