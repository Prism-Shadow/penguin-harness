/**
 * What a failed model request means to the person whose request it was: what happened, in one
 * sentence, and the one thing that helps. Each kind has both (`S.chat.failure`), and the notice,
 * the retry card and the failure's details say it alike.
 *
 * The kind is read from the record's `error_code`, the HTTP status the provider's message names
 * and, where neither tells two causes apart, the provider's own words (provider-error.ts). What
 * helps follows from the kind: the key, the provider's account, another model, or trying
 * again. Filing an issue is the answer only to a fault of ours.
 */
import { S, providerInfo } from "@prismshadow/penguin-web/internal";

import { askedWaitOf, breakdownOf, complaintOf, httpStatusOf } from "./provider-error";

export type FailureKind =
  | "key"
  | "credit"
  | "model"
  | "permission"
  | "busy"
  | "slow"
  | "down"
  | "offline"
  | "tooLong"
  | "fastMode"
  | "image"
  | "cutOff"
  | "garbled"
  | "refused"
  | "ours"
  | "unknown";

/** What helps: where the first button leads. */
export type FailureFix = "key" | "account" | "model" | "settings" | "again" | "report";

/** A failed request, as every record of one tells it. */
export interface FailedRequest {
  errorCode?: string | undefined;
  /** An old Trace's status spells the cause out where it carries no code. */
  status?: string | undefined;
  message?: string | undefined;
  model?: { provider: string; modelId: string } | undefined;
  /** The model the conversation went on to after the failure: the message goes to that one now. */
  switchedTo?: { provider: string; modelId: string } | undefined;
}

export function failureKind(failed: FailedRequest): FailureKind {
  const status = httpStatusOf(failed.message);
  const complaint = complaintOf(failed.message);
  switch (failed.errorCode ?? failed.status) {
    case "auth":
      return "key";
    case "rate_limited":
      return complaint === "credit" ? "credit" : "busy";
    case "denied":
      if (status === 402 || complaint === "credit") return "credit";
      if (status === 404 || complaint === "model") return "model";
      return complaint ?? (status === 403 ? "permission" : "refused");
    case "rejected":
      return complaint ?? (status === 413 ? "tooLong" : "refused");
    case "timeout":
      return "slow";
    // Everything the engine could not place is `network` too: an answer that broke off and a
    // provider that failed in the middle of one carry no status, only words.
    case "network":
      if (failed.message === undefined) return "offline";
      if (status === null) return complaint ?? breakdownOf(failed.message) ?? "unknown";
      return status >= 500 ? "down" : (complaint ?? "refused");
    case "malformed":
      return "garbled";
    case "output_truncated":
      return "cutOff";
    case "image_rejected":
      return "image";
    case "unsupported":
      return "fastMode";
    case "invalid_input":
      return "ours";
    default:
      return complaint ?? "unknown";
  }
}

/** The provider and the model as the sentences name them, and the provider's own page. */
function named(model: FailedRequest["model"]) {
  const t = S.chat.failure;
  const info = model === undefined ? undefined : providerInfo(model.provider);
  // "Custom" is where a model is filed, not who answers for it.
  const provider =
    model === undefined || model.provider === "custom" ? null : (info?.label ?? model.provider);
  return {
    provider: provider ?? t.provider,
    model: model?.modelId ?? t.model,
    account: info?.apiKeyUrl ?? null,
  };
}

/** What happened, in one sentence without its stop. */
export function failureWhat(
  failed: FailedRequest,
  kind: FailureKind = failureKind(failed),
): string {
  const { provider, model } = named(failed.model);
  const said =
    kind === "model" && failed.model === undefined
      ? S.chat.failure.noSuchModel(provider)
      : S.chat.failure.what[kind](provider, model);
  // The stand-in for a provider nobody named may open the sentence, and in Chinese stands among
  // Chinese words, without the spaces a Latin name has.
  return (
    said.startsWith(S.chat.failure.provider)
      ? `${said.charAt(0).toUpperCase()}${said.slice(1)}`
      : said
  ).replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, "");
}

export interface FailureHelp {
  kind: FailureKind;
  /** What happened, in one sentence without its stop. */
  what: string;
  /** What to do about it, in one sentence. */
  todo: string;
  fix: FailureFix;
  /** The button that does it. */
  label: string;
  /** `account`: the provider's own page. */
  href: string | null;
  /** Whether the failure may be a fault of ours: only then is filing an issue offered. */
  issue: boolean;
}

/** What happened and what helps. */
export function failureHelp(failed: FailedRequest): FailureHelp {
  const t = S.chat.failure;
  const kind = failureKind(failed);
  const { provider, account } = named(failed.model);
  const { model, switchedTo } = failed;
  // Another model has been chosen since: all that is left to do is to send the message again.
  const moved =
    switchedTo !== undefined &&
    kind !== "ours" &&
    (switchedTo.provider !== model?.provider || switchedTo.modelId !== model.modelId);
  const fix: FailureFix = moved
    ? "again"
    : kind === "key"
      ? "key"
      : kind === "credit" && account !== null
        ? "account"
        : kind === "fastMode"
          ? "settings"
          : kind === "ours"
            ? "report"
            : ["credit", "model", "permission", "tooLong", "image", "refused"].includes(kind)
              ? "model"
              : "again";
  const wait = fix === "again" ? askedWaitOf(failed.message) : null;
  return {
    kind,
    what: failureWhat(failed, kind),
    todo: moved
      ? t.switched(switchedTo.modelId)
      : wait !== null
        ? `${t.asksToWait(wait)}${t.thenRetry}`
        : t.todo[kind],
    fix,
    label: fix === "account" ? t.fixAccount(provider) : t.fix[fix],
    href: fix === "account" ? account : null,
    issue: kind === "ours" || kind === "unknown" || kind === "refused",
  };
}
