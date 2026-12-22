/**
 * A failure said in a toast: its words and, for every failure but a refusal, 「[报告问题]」 with
 * its problem report (lib/failure.tsx). A refusal (validation, sign-in, permission, not found, a
 * conflict, a limit) reads exactly as a plain `toastError` does; `toastError(text)` itself is for
 * a check the page made before any request.
 *
 * A request that found no server at all while the shell's banner says so raises no toast: the
 * banner is the one place that says it, for as long as it lasts (lib/server-reach.ts).
 */
import { toastError } from "@prismshadow/penguin-ui";
import type { Failure } from "@prismshadow/penguin-ui";
import { failureOf } from "./failure";
import type { FailureContext } from "./failure";
import { unlessServerAway } from "./server-reach";

export function toastApiError(err: unknown, ctx?: FailureContext): void {
  const failure = failureOf(err, ctx);
  unlessServerAway(err, () => toastFailure(failure));
}

export function toastFailure(failure: Failure): void {
  toastError(failure.text, failure.report === null ? undefined : { report: failure.report });
}
