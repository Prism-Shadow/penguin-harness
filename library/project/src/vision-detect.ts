/**
 * Vision capability detection for a configured model.
 *
 * The models dialog can leave "supports vision" unset and ask the model itself. Unlike the
 * protocol probes (services/protocol-detect.ts), this cannot be a deliberately invalid
 * request: the only way to learn whether an endpoint accepts image input is to send an
 * image and see what comes back. So this probe **is a real, billed completion** on the
 * user's credential. Everything here exists to make it the cheapest honest one:
 *
 *   - a 1x1 PNG (70 bytes) — the smallest thing that is still a decodable image;
 *   - a prompt asking for one word, with the same anti-thinking hint the connectivity
 *     probe uses, so reasoning models do not burn the budget before answering;
 *   - shared input probe limits and no tools, so the completion cannot run long.
 *
 * Verdict, deliberately three-valued — "it didn't work" and "it works and the answer is
 * no" are different facts, and only the first is worth telling the user to go check their
 * credentials over:
 *   - `supported`   the model accepted the image and answered;
 *   - `unsupported` the model answered *about the image being unacceptable* — a modality
 *     rejection is a definitive negative, not an error;
 *   - `failed`      anything else (auth, network, timeout, an unrelated 400): the probe
 *     learned nothing, so the capability stays exactly as the user left it.
 */
import type { LLMOutcome } from "@prismshadow/penguin-core";

/** What one vision probe concluded. */
export type VisionProbeOutcome = "supported" | "unsupported" | "failed";

/**
 * A 1x1 transparent PNG as a data URL — the smallest input that still decodes as an image
 * for every provider. Inline rather than read from disk: it must not depend on packaging.
 *
 * It must DECODE, not merely carry a PNG signature: a strict decoder (LiteLLM and the gateways
 * built on it) answers a short image with a 400 "unsupported image", which isImageRejection then
 * reads as the model refusing images. This 1x1 RGBA's IDAT inflates to exactly the five bytes its
 * IHDR declares (one filter byte plus four channels).
 */
export const VISION_PROBE_IMAGE =
  "data:image/png;base64," +
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg==";

/**
 * Vision probe prompt: one word out, no reasoning. Mirrors the connectivity probe's
 * trailing empty <think></think>, which many reasoning models read as "thinking already
 * closed" — without it the tiny output budget is spent before any answer appears.
 */
export const VISION_PROBE_PROMPT =
  'Reply with the single word "ok" and nothing else. Do not think or explain.\n<think></think>';

/**
 * Error wordings that mean "this model/endpoint will not take an image", as opposed to
 * "the request failed". Matched case-insensitively against the provider's error text.
 *
 * Kept broad on purpose: providers word this very differently (OpenAI-compatible servers
 * talk about the content part type, Anthropic about the block type, gateways about the
 * modality), and the cost of a miss is asymmetric — classifying a real modality rejection
 * as `failed` merely shows the generic "check your key and URL" message, which is
 * confusing but harmless, while the reverse would switch vision OFF on a working model.
 * So every pattern here names an image/modality concept explicitly; nothing matches on a
 * bare "invalid request". A model id or a host name can itself contain "vision" or
 * "multimodal", and an error about the key, the quota or the name quotes it, so those words
 * count only as part of a refusal.
 */
const UNSUPPORTED_PATTERNS: readonly RegExp[] = [
  /image[_ ]url/i,
  /not support image/i,
  /unsupported image/i,
  /image (?:input|content)/i,
  /invalid image/i,
  /image (?:is )?not supported/i,
  /no support for image/i,
  /content type ['"]image/i,
  /unsupported content/i,
  /cannot process image/i,
  /modality ['"]?image['"]? (?:is )?(?:not supported|unsupported)/i,
  /(?:\b(?:no|unsupported|without|lacks?)|(?:\bnot|n['’]t|\bcannot)(?: (?:supported|support|accept|allow|have|process|handle|a))?)(?: (?:the|any|input))* (?:vision-language|vision|multimodal|modality)(?![-\w/]|\.\w)/i,
  /(?<![-\w./])(?:vision|multimodal|modality)(?: (?:inputs?|content|capability|capabilities|support))? (?:is |are )?(?:currently )?(?:not (?:supported|available|enabled|allowed)|unsupported)\b/i,
];

/**
 * Whether a provider error says the model refused the IMAGE specifically. Only consulted
 * for a failed completion, so an ordinary success never reaches it.
 */
export function isImageRejection(message: string): boolean {
  return UNSUPPORTED_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Classify one probe run. `sawContent` mirrors the connectivity test's allowance: a model
 * that streamed real content and then tripped its tiny cap has demonstrably accepted the
 * image, which is the whole question here.
 */
export function classifyVisionProbe(outcome: LLMOutcome, sawContent: boolean): VisionProbeOutcome {
  if (outcome.status === "completed") return "supported";
  if (sawContent) return "supported";
  if (outcome.errorCode === "auth") return "failed";
  const detail =
    "errorMessage" in outcome && outcome.errorMessage ? outcome.errorMessage : outcome.status;
  return isImageRejection(String(detail)) ? "unsupported" : "failed";
}

/**
 * Classify a thrown error (the SDK can throw during construction or the first chunk, e.g.
 * on a missing credential). Same rule: only an image-specific complaint is a real "no".
 */
export function classifyVisionProbeError(err: unknown): VisionProbeOutcome {
  const message = err instanceof Error ? err.message : String(err);
  return isImageRejection(message) ? "unsupported" : "failed";
}
