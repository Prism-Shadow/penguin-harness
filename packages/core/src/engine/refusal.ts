/**
 * A provider's refusal of a request as sent (`fatal`, coded `rejected`) that the engine answers
 * itself instead of ending the run: recorded as what it turns out to be, a retried attempt.
 * Which answer applies is decided from the request's input and the context, never from the
 * provider's wording — providers word these refusals too many ways to match, and a wrong match
 * would end the run on something a retry can fix.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { LLMOutcome } from "../interfaces/index.js";
import { hasInputImages } from "./rejected-images.js";

const isRefusal = (outcome: LLMOutcome): boolean =>
  outcome.status === "fatal" && outcome.errorCode === "rejected";

function retried(outcome: LLMOutcome, errorCode: "image_rejected" | "rejected"): LLMOutcome {
  return {
    status: "retryable",
    errorCode,
    ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
  };
}

/**
 * The refusal of an input that holds images, taken as a rejection of the images: `retryable`,
 * coded `image_rejected`, to be sent again with every image replaced by a note. Null for any
 * other outcome — the same refusal of an input with no image refuses something in the
 * committed history or the request's parameters, beyond the reach of that retry.
 */
export function imageRejection(
  outcome: LLMOutcome,
  input: readonly AmspRecord[],
): LLMOutcome | null {
  return isRefusal(outcome) && hasInputImages(input) ? retried(outcome, "image_rejected") : null;
}

/**
 * The refusal a hand-off answers: `retryable`, still coded `rejected`, the turn to be sent again
 * on a new context. Null for any other outcome.
 */
export function handedOffRefusal(outcome: LLMOutcome): LLMOutcome | null {
  return isRefusal(outcome) ? retried(outcome, "rejected") : null;
}
