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

import {
  askedWaitOf,
  breakdownOf,
  complaintOf,
  faultsKey,
  httpStatusOf,
  isWebPage,
  lacksPermission,
  limitPasses,
  mayBeMissing,
  missesModel,
  namesOtherCause,
  namesRate,
  namesSender,
  providerSentenceOf,
} from "./provider-error";

export type FailureKind =
  | "key"
  | "credit"
  | "quota"
  | "model"
  | "permission"
  | "turnedAway"
  | "busy"
  | "slow"
  | "down"
  | "offline"
  | "notRunning"
  | "certificate"
  | "webPage"
  | "proxy"
  | "tooLong"
  | "fastMode"
  | "image"
  | "cutOff"
  | "garbled"
  | "refused"
  | "ours"
  | "unknown";

/** What helps: where the first button leads. */
export type FailureFix = "key" | "account" | "model" | "settings" | "network" | "again" | "report";

/** A failed request, as every record of one tells it. */
export interface FailedRequest {
  errorCode?: string | undefined;
  /** An old Trace's status spells the cause out where it carries no code. */
  status?: string | undefined;
  message?: string | undefined;
  model?: { provider: string; modelId: string } | undefined;
  /** The model the conversation went on to after the failure: the message goes to that one now. */
  switchedTo?: { provider: string; modelId: string } | undefined;
  /** What the person who reads it may not change. */
  locked?: LockedSettings | undefined;
}

/** Settings that belong to somebody else: a Project's owner has the models', an admin the proxy's. */
export interface LockedSettings {
  models: boolean;
  network: boolean;
}

/** What the provider's words complain of, with a right that is missing told from a model that is. */
function complaintIn(message: string | undefined): FailureKind | null {
  const complaint = complaintOf(message);
  if (complaint !== "model" || !lacksPermission(message)) return complaint;
  // "… does not exist or you do not have access to it": which of the two, nobody can say.
  return mayBeMissing(message) ? "refused" : "permission";
}

/** What a 401 may complain of instead of the key; "permission" and "refused" are a model's. */
const NOT_THE_KEY: ReadonlySet<FailureKind> = new Set([
  "credit",
  "quota",
  "model",
  "permission",
  "refused",
]);

export function failureKind(failed: FailedRequest): FailureKind {
  const status = httpStatusOf(failed.message);
  const complaint = complaintIn(failed.message);
  // Whatever the code: no model answered, but a guard or a sign-in page on the way, or an address
  // that serves none. One that failed itself (5xx) or found the message too big said that much.
  const page = isWebPage(failed.message) && status !== 413 && (status === null || status < 500);
  if (page && complaint !== "proxy") return "webPage";
  const code = failed.errorCode ?? failed.status;
  const refusal = ["auth", "rate_limited", "denied", "rejected"].includes(code ?? "");
  if (refusal && namesOtherCause(failed.message)) return "refused";
  // Too many requests from an address are still too many requests.
  if (refusal && code !== "rate_limited" && namesSender(failed.message)) return "refused";
  switch (code) {
    case "auth":
      // Gateways answer an empty account and a model they don't have with a 401 too.
      return complaint !== null && NOT_THE_KEY.has(complaint) && !faultsKey(failed.message)
        ? complaint
        : "key";
    case "rate_limited":
      return (complaint === "credit" || complaint === "quota") && !limitPasses(failed.message)
        ? complaint
        : "busy";
    case "denied":
      if (status === 402) return "credit";
      if (complaint !== null) return complaint;
      if (status === 404 && missesModel(failed.message)) return "model";
      return lacksPermission(failed.message) ? "permission" : "refused";
    case "rejected":
      return complaint ?? (status === 413 ? "tooLong" : "refused");
    case "timeout":
      return "slow";
    // Everything the engine could not place is `network` too: an answer that broke off and a
    // provider that failed in the middle of one carry no status, only words.
    case "network":
      if (failed.message === undefined) return "offline";
      if (status === null) return complaint ?? breakdownOf(failed.message) ?? "unknown";
      return status >= 500 ? "down" : status === 408 ? "slow" : (complaint ?? "refused");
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
    /** An address that a person typed: a group of their own, or a model filed under "Custom". */
    own: model !== undefined && (info === undefined || model.provider === "custom"),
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
  const status = kind === "refused" ? httpStatusOf(failed.message) : null;
  const what =
    kind === "model" && failed.model === undefined
      ? S.chat.failure.noSuchModel(provider)
      : // A page that says 413 comes from what stands before the model, with a limit of its own.
        S.chat.failure.what[kind](
          provider,
          kind === "tooLong" && isWebPage(failed.message) ? provider : model,
        );
  // Nobody can say more about a refusal than who refused and with which code.
  const said = status === null ? what : S.chat.failure.withStatus(what, status);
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
  /** The provider's own sentence, where nobody can say for certain what happened; null otherwise. */
  words: string | null;
  fix: FailureFix;
  /** The button that does it. */
  label: string;
  /** `account`: the provider's own page. */
  href: string | null;
  /** Whether the failure may be a fault of ours: only then is filing an issue offered. */
  issue: boolean;
}

const FIXED_BY_ANOTHER_MODEL: ReadonlySet<FailureKind> = new Set([
  "credit",
  "quota",
  "model",
  "permission",
  "turnedAway",
  "tooLong",
  "image",
  "refused",
]);

/** What an address of one's own may be to blame for: `ownTodo` says so. */
const MAYBE_THE_ADDRESS = [
  "webPage",
  "garbled",
  "offline",
  "notRunning",
  "certificate",
  "refused",
] as const;

/** Whether nobody can say for certain what happened, so that the provider's words are shown. */
const unsure = (kind: FailureKind, { message }: FailedRequest): boolean =>
  kind === "refused" ||
  kind === "unknown" ||
  // The code for too many requests, with a sentence about something else.
  (kind === "busy" &&
    askedWaitOf(message) === null &&
    !limitPasses(message) &&
    !namesRate(message));

/** What is left to somebody who may not open the settings that would help: who can, and a way on. */
function withoutSettings(
  kind: FailureKind,
  fix: FailureFix,
  locked: LockedSettings | undefined,
): { fix: FailureFix; todo: string } | null {
  const t = S.chat.failure.lockedTodo;
  if (locked?.network && fix === "network")
    return { fix: "again", todo: kind === "proxy" ? t.proxy : t.network };
  if (!locked?.models) return null;
  if (fix === "key") return { fix: "model", todo: t.key };
  if (fix === "settings") return { fix: "model", todo: t.settings };
  if (fix === "account" || ["credit", "quota", "permission"].includes(kind))
    return { fix: "model", todo: t.account };
  return null;
}

/** What happened and what helps. */
export function failureHelp(failed: FailedRequest): FailureHelp {
  const t = S.chat.failure;
  const kind = failureKind(failed);
  const { own, provider, account } = named(failed.model);
  const { model, switchedTo } = failed;
  // Another model has been chosen since: all that is left to do is to send the message again.
  const moved =
    switchedTo !== undefined &&
    kind !== "ours" &&
    (switchedTo.provider !== model?.provider || switchedTo.modelId !== model.modelId);
  const address = own ? MAYBE_THE_ADDRESS.find((it) => it === kind) : undefined;
  const helps: FailureFix = moved
    ? "again"
    : kind === "key"
      ? "key"
      : (kind === "credit" || kind === "quota") && account !== null
        ? "account"
        : kind === "fastMode" || address !== undefined
          ? "settings"
          : kind === "proxy" || kind === "webPage"
            ? "network"
            : kind === "ours"
              ? "report"
              : FIXED_BY_ANOTHER_MODEL.has(kind)
                ? "model"
                : "again";
  const instead = moved ? null : withoutSettings(kind, helps, failed.locked);
  const fix = instead?.fix ?? helps;
  const wait = helps === "again" ? askedWaitOf(failed.message) : null;
  return {
    kind,
    what: failureWhat(failed, kind),
    todo: moved
      ? t.switched(switchedTo.modelId)
      : wait !== null
        ? `${t.asksToWait(wait)}${t.thenRetry}`
        : (instead?.todo ?? (address !== undefined ? t.ownTodo[address] : t.todo[kind])),
    words: !moved && unsure(kind, failed) ? providerSentenceOf(failed.message) : null,
    fix,
    label: fix === "account" ? t.fixAccount(provider) : t.fix[fix],
    href: fix === "account" ? account : null,
    issue: kind === "ours" || kind === "unknown" || kind === "refused",
  };
}
