/**
 * What a failed model request means to the person whose request it was: what happened, in one
 * sentence, and the one thing that helps. The notice, the retry line and the failure's details all
 * say it from here.
 *
 * `KINDS` is the whole of it: read from the top, the first row that fits the record's `error_code`,
 * the HTTP status and the provider's words gives the kind, and the kind its words
 * (`S.chat.failure.kinds`) and its button. A row claims only what the message says. What fits none
 * is said as far as it is known: who refused, with which code, in the provider's own sentence.
 */
import { S, providerInfo } from "@prismshadow/penguin-web/internal";
import { askedWaitOf, httpStatusOf, providerSentenceOf } from "./provider-error";

type ModelRef = { provider: string; modelId: string };

/** Where the first button leads. */
export type FailureFix = "key" | "account" | "model" | "settings" | "network" | "again" | "report";
export type FailureKind = keyof typeof S.chat.failure.kinds;

/** A failed request, as every record of one tells it. */
export interface FailedRequest {
  errorCode?: string | undefined;
  /** An old Trace's status spells the cause out where it carries no code. */
  status?: string | undefined;
  message?: string | undefined;
  model?: ModelRef | undefined;
  /** The model the conversation went on to after the failure: the message goes to that one now. */
  switchedTo?: ModelRef | undefined;
  /** What the person who reads it may not change. */
  locked?: LockedSettings | undefined;
}

/** Settings that belong to somebody else: a Project's owner has the models', an admin the proxy's. */
export interface LockedSettings {
  models: boolean;
  network: boolean;
}

/** What helps with each kind; Retry with the rest. */
const FIX: { readonly [kind in FailureKind]?: FailureFix } = {
  key: "key",
  credit: "account",
  quota: "account",
  proxy: "network",
  webPage: "network",
  fastMode: "settings",
  turnedAway: "model",
  permission: "model",
  model: "model",
  tooLong: "model",
  image: "model",
  refused: "model",
  ours: "report",
};

interface Row {
  kind: FailureKind;
  /** The record's codes it is for; any when absent. */
  codes?: readonly string[];
  /** The HTTP statuses that say it by themselves. */
  status?: (status: number) => boolean;
  /** The words that say it. A row with neither is what its codes mean without any. */
  says?: RegExp;
}

const REFUSED = ["auth", "rate_limited", "denied", "rejected"];

const KINDS: readonly Row[] = [
  // Codes that say it by themselves.
  { kind: "slow", codes: ["timeout"] },
  { kind: "cutOff", codes: ["output_truncated"] },
  { kind: "image", codes: ["image_rejected"] },
  { kind: "fastMode", codes: ["unsupported"] },
  { kind: "ours", codes: ["invalid_input"] },
  // What stands between here and the model, whatever code its answer was given.
  {
    kind: "proxy",
    says: /\bproxy\b[^.\n]{0,40}\b407\b|\b407\b[^.\n]{0,40}\bproxy\b|proxy authentication/i,
  },
  { kind: "tooLong", status: (s) => s === 413 },
  { kind: "down", status: (s) => s >= 500 },
  { kind: "webPage", says: /<(?:!doctype|html)\b/i },
  // Google words a limit that passes like an empty account, and says when to ask again.
  {
    kind: "busy",
    codes: ["rate_limited"],
    says: /\brate\b(?!.*too large)|too many|retry in \d|retry-after: \d|quota exceeded for (?:quota )?metric|频率|频繁|限流/i,
  },
  // Refusals that carry another cause's code; only the provider's sentence says what to do.
  {
    kind: "refused",
    codes: REFUSED,
    says: /must be verified|request too large for|\bIP (?:address|not)|IP ?(?:地址|白名单)|does not exist or you do not have access/i,
  },
  {
    kind: "key",
    codes: REFUSED,
    says: /\b(?:invalid|incorrect|missing|expired|no) (?:api[ _-]?)?(?:key|token)\b(?! (?:quota|balance|group))|\b(?:key|token)\b(?! (?:quota|balance|group))[^.]{0,60}\b(?:not valid|no longer valid|invalid|expired|revoked|disabled)\b|another api key|无效的?(?:令牌|密钥)|(?:令牌|密钥)(?!额度|分组)[^，。]{0,30}(?:无效|过期|失效|禁用)/i,
  },
  {
    kind: "turnedAway",
    says: /unsupported_country|country, region,? or territory|location is not supported|not (?:available|supported) in (?:your|this) (?:country|region|location)/i,
  },
  {
    kind: "credit",
    status: (s) => s === 402,
    says: /insufficient[ _-]?(?:account )?(?:balance|credits?|funds)|credit balance is too low|out of credits?|credits (?:are|have been) (?:depleted|exhausted|used up)|余额不足|欠费/i,
  },
  {
    kind: "quota",
    says: /insufficient[ _-]?quota|exceeded your current quota|billing (?:details|hard limit)|spend(?:ing)? (?:cap|limit)|额度已(?:用尽|用完|耗尽)/i,
  },
  {
    kind: "tooLong",
    says: /context[ _-]?(?:length|window)|(?:prompt|input|request) (?:is )?too (?:long|large)|exceeds? the (?:maximum|max|limit)[^.]{0,40}tokens?|range of input length|上下文(?:长度|超)|输入(?:过长|太长)/i,
  },
  {
    kind: "permission",
    codes: REFUSED,
    says: /permission (?:to|for)\b|not (?:authori[sz]ed|entitled|permitted) to|not have access to|无权|没有权限/i,
  },
  {
    kind: "model",
    codes: REFUSED,
    says: /model[ _-]?(?:not[ _-]?(?:found|exist)|does ?n[o'’]t exist)|(?:no such|unknown|invalid) model|\bmodel \S+ (?:does not exist|(?:was )?not found|is not supported$)|"message":"model: \S+"|模型不存在/i,
  },
  // What an error code means when no words say otherwise.
  { kind: "key", codes: ["auth"] },
  { kind: "garbled", codes: ["malformed"] },
  // A connection that broke, or never came about: Node, the SDKs and the providers in mid-answer.
  { kind: "busy", codes: ["network"], says: /rate[ _-]?limit|too many requests/i },
  {
    kind: "slow",
    status: (s) => s === 408,
    says: /(?:body|headers) timeout|request timed out/i,
  },
  {
    kind: "down",
    codes: ["network"],
    says: /overloaded|internal (?:server )?error|api_error|server_error|(?:service|temporarily) unavailable|bad gateway|繁忙/i,
  },
  {
    kind: "garbled",
    codes: ["network"],
    says: /^terminated\b|ended without|premature close|unexpected end|incomplete json/i,
  },
  {
    kind: "certificate",
    codes: ["network"],
    says: /certificate|self[- ]signed|\bCERT_|\bERR_TLS_/i,
  },
  { kind: "notRunning", codes: ["network"], says: /\bECONNREFUSED\b/i },
  {
    kind: "offline",
    codes: ["network"],
    says: /^$|fetch failed|connection error|connect timeout|socket hang up|\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|E(?:NET|HOST)(?:UNREACH|DOWN)|ETIMEDOUT|EPIPE)\b/i,
  },
];

/** What failed, and whether that is certain; if not, the provider's own sentence says more. */
function kindOf(failed: FailedRequest): { kind: FailureKind; isSure: boolean } {
  const { errorCode, status, message = "" } = failed;
  const code = errorCode ?? status ?? "";
  const http = httpStatusOf(message);
  const row = KINDS.find(
    (it) =>
      (it.codes === undefined || it.codes.includes(code)) &&
      ((it.status === undefined && it.says === undefined) ||
        (http !== null && it.status?.(http) === true) ||
        it.says?.test(message) === true),
  );
  if (row !== undefined) return { kind: row.kind, isSure: row.kind !== "refused" };
  if (code === "rate_limited") return { kind: "busy", isSure: false };
  const isRefusal = REFUSED.includes(code) || http !== null;
  return { kind: isRefusal ? "refused" : "unknown", isSure: false };
}

/** The provider and the model as the sentences name them. */
function named(model: ModelRef | undefined) {
  const info = model === undefined ? undefined : providerInfo(model.provider);
  // "Custom" is where a model is filed, not who answers for it.
  const isFiled = model === undefined || model.provider === "custom";
  return {
    /** An address that a person typed: a group of their own, or a model filed under "Custom". */
    isOwn: model !== undefined && (info === undefined || isFiled),
    provider: isFiled ? S.chat.failure.provider : (info?.label ?? model.provider),
    model: model?.modelId ?? S.chat.failure.model,
    account: info?.apiKeyUrl ?? null,
  };
}

/** What happened, in one sentence without its stop. */
export function failureWhat(failed: FailedRequest, kind = kindOf(failed).kind): string {
  const { provider, model } = named(failed.model);
  const what = S.chat.failure.kinds[kind].what(provider, model);
  const status = kind === "refused" ? httpStatusOf(failed.message) : null;
  const said = status === null ? what : S.chat.failure.withStatus(what, status);
  // "The model provider" in a name's place opens a sentence with a capital, and in Chinese it
  // stands without the spaces that a name has.
  const isNamed = !said.startsWith(S.chat.failure.provider);
  return (isNamed ? said : `${said.charAt(0).toUpperCase()}${said.slice(1)}`).replace(
    /(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,
    "",
  );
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

/** What an address of one's own may be to blame for. */
const MAYBE_THE_ADDRESS = ["webPage", "garbled", "offline", "notRunning", "certificate", "refused"];

/** What happened and what helps. */
export function failureHelp(failed: FailedRequest): FailureHelp {
  const t = S.chat.failure;
  const { kind, isSure } = kindOf(failed);
  const { isOwn, provider, account } = named(failed.model);
  const { model, switchedTo, locked } = failed;
  let fix: FailureFix = FIX[kind] ?? "again";
  let todo: string = t.kinds[kind].todo;
  if (isOwn && MAYBE_THE_ADDRESS.includes(kind)) [fix, todo] = ["settings", t.checkAddress];
  if (fix === "account" && account === null) fix = "model";
  if (locked?.network && fix === "network") [fix, todo] = ["again", t.askAdmin];
  if (locked?.models && ["key", "settings", "account"].includes(fix))
    [fix, todo] = ["model", t.askOwner];
  const wait = askedWaitOf(failed.message);
  if (fix === "again" && wait !== null) todo = `${t.asksToWait(wait)}${t.thenRetry}`;
  // Another model has been chosen since: all that is left to do is to send the message again.
  const hasMoved =
    switchedTo !== undefined &&
    kind !== "ours" &&
    (switchedTo.provider !== model?.provider || switchedTo.modelId !== model.modelId);
  if (hasMoved) [fix, todo] = ["again", t.switched(switchedTo.modelId)];
  return {
    kind,
    what: failureWhat(failed, kind),
    todo,
    words: isSure || hasMoved ? null : providerSentenceOf(failed.message),
    fix,
    label: fix === "account" ? t.fixAccount(provider) : t.fix[fix],
    href: fix === "account" ? account : null,
    issue: ["ours", "unknown", "refused"].includes(kind),
  };
}
