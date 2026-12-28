/**
 * Facts a provider's error message states in its own words, read back out of it: the records
 * carry the message (`request_end.error_message`) and not these facts on their own, so the
 * conversation's failure line and its report find them here rather than in fields of their own.
 *
 * - The HTTP status: the SDKs lead their errors with it ("503 {…}", "HTTP 429 …"), and gateways
 *   and bodies name it ("status code 502", `"status": 503`, `"code": 403`).
 * - The request id, where the provider names one for its support to look up (`"request_id":
 *   "req_…"`, "request ID req_…", `x-request-id: …`).
 * - The sentence meant for a person, when the message is a JSON body (`400 {"type":"error",
 *   "error":{…,"message":"…"}}`): what a notice shows in place of the raw body.
 * - The wait the provider asks for, which core puts at the message's end (`(Retry-After: 90 s)`).
 *
 * Null when the message does not say (the sentence: the message as it came): nothing is guessed.
 */
import { redactSecrets } from "@prismshadow/penguin-web/internal";

const LEADING_STATUS = /^\s*(?:HTTP\s*)?([1-5]\d\d)(?!\d)\b/i;
const NAMED_STATUS =
  /\b(?:status(?:[ _]?code)?|HTTP\/\d(?:\.\d)?|code(?="))["']?\s*[:=]?\s*["']?([1-5]\d\d)(?!\d)/i;
const REQUEST_ID =
  /\b(?:x-)?request[_ -]?id["']?\s*[:=]?\s*["']?([A-Za-z0-9][A-Za-z0-9_.:-]{5,127})/i;

/** The HTTP status the message leads with or names; null when it names none. */
export function httpStatusOf(message: string | undefined): number | null {
  if (message === undefined) return null;
  const found = LEADING_STATUS.exec(message) ?? NAMED_STATUS.exec(message);
  return found === null ? null : Number(found[1]);
}

const ASKED_WAIT = / \(Retry-After: (\d+) s\)$/;

/** How long the provider asks to wait before the next request (s); null when it asks for nothing. */
export function askedWaitOf(message: string | undefined): number | null {
  const found = ASKED_WAIT.exec(message ?? "");
  return found === null ? null : Number(found[1]);
}

/** The request id the message names; null when it names none. */
export function requestIdOf(message: string | undefined): string | null {
  if (message === undefined) return null;
  // A trailing sentence stop is the sentence's, not the id's.
  return REQUEST_ID.exec(message)?.[1]?.replace(/[.:]+$/, "") ?? null;
}

/**
 * The sentence a provider's error says to a person. When the message is a JSON body, alone or
 * after the HTTP status an SDK leads with, that is the body's `error.message`, else its
 * `message`, else `error` or `detail` when either is a sentence. Any other message — plain text,
 * prose with a body inside it, a body holding no such sentence, one that does not parse — comes
 * back as it came.
 */
export function providerWordsOf(message: string): string {
  const start = message.indexOf("{");
  if (start === -1) return message;
  // Only the status may come before the body: anything else makes the whole message prose.
  if (!/^[\s:-]*$/.test(message.slice(0, start).replace(LEADING_STATUS, ""))) return message;
  let body: unknown;
  try {
    body = JSON.parse(message.slice(start).replace(ASKED_WAIT, ""));
  } catch {
    return message;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return message;
  const { error, message: said, detail } = body as Record<string, unknown>;
  const inner =
    error !== null && typeof error === "object" ? (error as { message?: unknown }).message : null;
  for (const words of [inner, said, error, detail]) {
    if (typeof words === "string" && words.trim() !== "") return words;
  }
  return message;
}

/**
 * What a provider's message says went wrong, where the HTTP status alone does not: the same 400
 * or 429 stands for a wrong key, an empty account, a model that is not there and an input that is
 * too long, depending on who answers. Read from the error codes and the sentences the providers
 * send; null when none of them is there.
 */
export type ProviderComplaint =
  "key" | "credit" | "quota" | "model" | "tooLong" | "turnedAway" | "proxy";

const COMPLAINTS: readonly (readonly [ProviderComplaint, RegExp])[] = [
  // A proxy on the way that wants a name and a password.
  ["proxy", /\bproxy\b[^.\n]{0,40}\b407\b|\b407\b[^.\n]{0,40}\bproxy\b|proxy authentication/i],
  // Where the request comes from: a country that the provider does not serve.
  [
    "turnedAway",
    /unsupported_country|country, region,? or territory|location is not supported|not (?:available|supported) in (?:your|this) (?:country|region|location)/i,
  ],
  [
    "credit",
    /insufficient[ _-]?(?:account )?(?:balance|credits?|funds)|credit balance is too low|out of credits?|credits (?:are|have been) (?:depleted|exhausted|used up)|payment required|余额不足|欠费/i,
  ],
  // No credit left, or a limit that the account set for itself: the providers word both alike.
  [
    "quota",
    /insufficient[ _-]?quota|exceeded your current quota|billing (?:details|hard limit)|spend(?:ing)? (?:cap|limit)|额度已(?:用尽|用完|耗尽)/i,
  ],
  [
    "tooLong",
    /context[ _-]?(?:length|window)|(?:prompt|input|request|message) (?:is )?too (?:long|large)|exceeds? the (?:maximum|max|limit)[^.]{0,40}tokens?|exceeded model token limit|range of input length|上下文(?:长度|超)|输入(?:过长|太长)/i,
  ],
  [
    "model",
    /model[ _-]?(?:not[ _-]?(?:found|exist)|does ?n[o'’]t exist|does not exist)|(?:no such|unknown|invalid) model|\bmodels?\b\S*(?:\s+\S+){0,4}?\s+(?:does not exist|not found|is not available(?! (?:in|on|for|to|with|under)\b))|\bmodel (?!is\b)\S+ (?:is )?not supported(?! (?:in|on|for|to|with|under|by|when|via)\b)|模型不存在/i,
  ],
  [
    "key",
    /(?:invalid|incorrect|wrong|expired|missing)[ _-]?(?:x-)?api[ _-]?key|api[ _-]?key (?:is )?(?:not valid|invalid|expired|missing)|use (?:another|a different) api[ _-]?key/i,
  ],
];

/**
 * Whether the provider means a limit that passes by itself, and not an empty account: Google words
 * both alike ("exceeded your current quota"), and says when to ask again, or which limit it was.
 */
export function limitPasses(message: string | undefined): boolean {
  return /quota exceeded for (?:quota )?metric|retry in \d|retry-after: \d/i.test(message ?? "");
}

/** Whether what answered sent a web page: a guard on the way, or an address that serves no model. */
export function isWebPage(message: string | undefined): boolean {
  return /<(?:!doctype|html)\b/i.test(message ?? "");
}

/**
 * Whether a refusal is about something that its code gives another name: an organization nobody has
 * verified (a missing model), or one request above the account's own limit (too many of them). Only
 * the sentence says what to do about these.
 */
export function namesOtherCause(message: string | undefined): boolean {
  return /must be verified|request too large for[^\n]*\blimit\b/i.test(message ?? "");
}

/** Whether a refusal names the address the request came from, which its code may call a wrong key. */
export function namesSender(message: string | undefined): boolean {
  return /\bIP[ _]?(?:address|not|地址|白名单)/i.test(message ?? "");
}

/** What an SDK says itself when an answer held no sentence that it could read. */
const SDK_WORDS =
  /^(?:status code \(no body\)|API error occurred\b|Unexpected Status or Content-Type\b)/i;
/** The error code that core adds after a sentence without it; the provider may name a field like that. */
const ADDED_CODE =
  / \([a-z]+(?:_[a-z]+)*_(?:error|exceeded|found|quota|denied|parameter|value|request|api_key|unsupported|failed|disabled|expired|reached|verification)\)$/;

/**
 * The provider's sentence, once and without a status, a code, a page or a body; null for none.
 * Only what came in a body or after an HTTP status is the provider's: any other message is what an
 * SDK or Node says of an answer it could not use.
 */
function sentenceIn(message: string | undefined): string | null {
  const whole = (message ?? "").replace(ASKED_WAIT, "").trim();
  const said = providerWordsOf(whole);
  if (said === whole && !LEADING_STATUS.test(whole)) return null;
  const words = said
    .replace(LEADING_STATUS, "")
    .replace(ADDED_CODE, "")
    .trim()
    // Records from before core said it once.
    .replace(/^(.+): \1$/s, "$1");
  return words === "" || SDK_WORDS.test(words) || isWebPage(words) || /^[[{]/.test(words)
    ? null
    : words;
}

/** The provider's sentence as a notice can show it: without a key or password that it repeats. */
export function providerSentenceOf(message: string | undefined): string | null {
  const words = sentenceIn(message);
  return words === null ? null : redactSecrets(words);
}

/** What has a quota or a group of its own is the key; what is wrong with those is not. */
const NOT_ITS_QUOTA =
  "(?! (?:quota|balance|credits?|budget|plan|group|limit|count|usage|alias|permissions?)\\b)";
const NOT_ITS_QUOTA_ZH = "(?! ?的?(?:额度|余额|配额|分组|次数|权限))";
const NOT_THE_QUOTA_OF =
  "(?<!\\b(?:quota|balance|credits?|budget|plan|limit|model|model \\S+) (?:of|for|on) (?:\\w+ ){0,3})";
/** The key as the sentence repeats it. */
const REPEATED = String.raw`(?: (?=\S*[\d*…"'\`[])\S+)?`;

const KEY_FAULTS: readonly RegExp[] = [
  // "Invalid token", "Missing API key", "invalid x-api-key".
  new RegExp(
    String.raw`\b(?:invalid|incorrect|wrong|missing|expired|revoked|disabled)[ _-]["'\`]?(?:(?:x|api|access|auth|authentication|authorization|bearer|secret)[ _-]?)*(?:key|token)\b${NOT_ITS_QUOTA}`,
    "i",
  ),
  // "No API key provided", "You didn't provide an API key".
  /\bno (?:\w+[ _-]){0,2}(?:key|token) (?:was |is )?(?:provided|supplied|set)\b|\b(?:did|do)(?: not|n['’]t) provide (?:an?|any|your) (?:\w+[ _-]){0,2}(?:key|token)\b/i,
  // "API key not valid", "Token sk-… is disabled", "the key you provided has been revoked". Only the
  // key itself may stand between: a token's quota that has expired is no fault of the key.
  new RegExp(
    String.raw`${NOT_THE_QUOTA_OF}\b(?:key|token)\b["'\`:]*(?: (?:(?:that )?you )?provided)?${REPEATED} (?:(?:(?:is|was|has|been|already|\w+ly) ){0,3}(?:not valid|invalid|incorrect|wrong|missing|expired|revoked|disabled|deactivated)|is(?: no longer|n['’]t) valid)\b`,
    "i",
  ),
  new RegExp(
    `(?:无效|错误|过期|失效|禁用|缺少|未提供)的? ?(?:api ?)?(?:令牌|密钥|key|token)${NOT_ITS_QUOTA_ZH}`,
    "i",
  ),
  // "令牌已过期", and with the key between: "令牌 [sk-…] 已过期".
  /(?:令牌|密钥|key|token)(?: ?\[[^\]\n]*\]+| (?=\S*[\d*…])[\w*….-]+)? ?(?:是|已经?)?被?(?:无效|不正确|错误(?!次数)|过期|失效|禁用|停用|吊销|撤销)/i,
];

/** Whether the provider's sentence finds fault with the key itself, whatever else it speaks of. */
export function faultsKey(message: string | undefined): boolean {
  const words = providerSentenceOf(message) ?? message ?? "";
  return KEY_FAULTS.some((said) => said.test(words));
}

/** Whether a refusal says that the key lacks the right to what was asked for: in the sentence, for the body's own word for a 403 is "permission" whatever the cause. */
export function lacksPermission(message: string | undefined): boolean {
  return /permission (?:to|for)\b|not (?:authori[sz]ed|entitled|allowed|permitted) to|not have access|n[’']t have access|无权|没有权限/i.test(
    providerWordsOf(message ?? ""),
  );
}

/** Whether a sentence leaves open if the model is missing or the account may not use it. */
export function mayBeMissing(message: string | undefined): boolean {
  return /does ?n[o'’]t exist|not (?:found|exist)|不存在/i.test(providerWordsOf(message ?? ""));
}

/** Whether a sentence is about how often one may ask, as the code for too many requests is. */
export function namesRate(message: string | undefined): boolean {
  return /\brate\b|too many|too (?:fast|frequent)|\bper (?:sec|min|hour|day)|频率|频繁|限流/i.test(
    message ?? "",
  );
}

/**
 * Whether a "not found" means the model: the sentence is its name alone ("model: claude-…"), or says
 * that a model isn't there. Otherwise the address may be what is missing, or what the model is asked
 * through ("this model is only supported in v1/responses").
 */
export function missesModel(message: string | undefined): boolean {
  const words = sentenceIn(message) ?? "";
  return /^model: \S+$/i.test(words) || (/\bmodels?\b|模型/i.test(words) && mayBeMissing(message));
}

export function complaintOf(message: string | undefined): ProviderComplaint | null {
  if (message === undefined) return null;
  return COMPLAINTS.find(([, said]) => said.test(message))?.[0] ?? null;
}

/**
 * What went wrong on the way where no status says it: a provider that failed or was overloaded in
 * the middle of its answer, one that went silent, an answer that broke off, or a provider that
 * could not be reached: because nothing runs at the address (its own, or a proxy's), because its
 * certificate was not accepted, or at all. Read from the words of the providers, the SDKs and
 * Node's fetch; null when none of them is there.
 */
export type Breakdown =
  "busy" | "down" | "slow" | "garbled" | "certificate" | "notRunning" | "offline";

const BREAKDOWNS: readonly (readonly [Breakdown, RegExp])[] = [
  ["busy", /rate[ _-]?limit|too many requests/i],
  [
    "down",
    /overloaded|internal (?:server )?error|api_error|server_error|(?:service|temporarily) unavailable|bad gateway|(?:服务|系统)[^，。]{0,4}繁忙/i,
  ],
  ["slow", /(?:body|headers) timeout|UND_ERR_(?:BODY|HEADERS)_TIMEOUT|request timed out/i],
  ["garbled", /^terminated\b|ended without|premature close|unexpected end|incomplete json/i],
  ["certificate", /certificate|self[- ]signed|\bCERT_|\bERR_TLS_|UNABLE_TO_(?:VERIFY|GET)/i],
  ["notRunning", /\bECONNREFUSED\b/i],
  [
    "offline",
    /fetch failed|connection error|connect timeout|other side closed|socket hang up|HTTP tunneling|\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ENETUNREACH|ENETDOWN|EHOSTUNREACH|EHOSTDOWN|ETIMEDOUT|EPIPE|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)\b/i,
  ],
];

export function breakdownOf(message: string): Breakdown | null {
  return BREAKDOWNS.find(([, said]) => said.test(message))?.[0] ?? null;
}
