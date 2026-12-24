/**
 * A provider refusal the engine answers itself instead of ending the run on it. Pure.
 *
 * A request refused as sent (`fatal` / `rejected`: HTTP 400, 413, 415 or 422) has two answers,
 * tried in this order:
 *
 * - `replace_images` — the input holds images. The refusal is taken as a rejection of the
 *   images, whatever the message says: providers word these refusals too many ways to match,
 *   and a wrong match would end the run on something a resend can fix. The images become a
 *   fixed note and the request goes again at once.
 * - `hand_off` — the input holds none, so what is refused is in the history or the request's
 *   parameters, beyond the reach of a resend. Where the caller allows it, the context is
 *   closed and the request goes again behind a hand-off note.
 *
 * Either way the refused request is recorded as what it turns out to be: a retried attempt.
 */
import type { AmspRecord, ErrorCode } from "@prismshadow/amsp/records";
import type { LLMOutcome } from "../interfaces/index.js";
import { hasInputImages } from "./rejected-images.js";

export type RefusalAnswer = "replace_images" | "hand_off";

/**
 * The engine's answer to the `outcome` of a request that sent `input`, or null when it is not a
 * refusal the engine answers. An LLM that already reports the image code itself gets the same
 * answer while images remain. The input is searched for images only once a refusal is at hand.
 */
export function refusalAnswer(
  outcome: LLMOutcome,
  input: readonly AmspRecord[],
  mayHandOff: boolean,
): RefusalAnswer | null {
  const refused = outcome.status === "fatal" && outcome.errorCode === "rejected";
  const imagesRefused = outcome.status === "retryable" && outcome.errorCode === "image_rejected";
  if (!refused && !imagesRefused) return null;
  if (hasInputImages(input)) return "replace_images";
  return refused && mayHandOff ? "hand_off" : null;
}

/** The refused request's outcome as recorded: `retryable`, the provider's text kept. */
export function asRetriedAttempt(outcome: LLMOutcome, answer: RefusalAnswer): LLMOutcome {
  return {
    status: "retryable",
    errorCode: answer === "replace_images" ? "image_rejected" : "rejected",
    ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
  };
}

/**
 * A failure waiting may cure, which the ladder is for. A response cut off at its output cap is
 * `retryable` too, but asking again gives the same cut: only a turn's `[turn_retried]` block,
 * which carries the cut output forward, makes a resend worth it.
 */
export function isTransient(outcome: LLMOutcome): boolean {
  return outcome.status === "retryable" && outcome.errorCode !== "output_truncated";
}

/** Whether a request failed, as against one that completed or that the user stopped. */
export function isFailure(outcome: LLMOutcome): boolean {
  return outcome.status === "fatal" || outcome.status === "retryable";
}

/** The error pair of a failed outcome, as a record carries it. */
export function errorPairOf(outcome: LLMOutcome): {
  errorCode?: ErrorCode;
  errorMessage?: string;
} {
  return {
    ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
    ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
  };
}
