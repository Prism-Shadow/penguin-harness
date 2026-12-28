/**
 * The name the output limit goes out under on an OpenAI-compatible endpoint.
 *
 * MMSP's Chat Completions clients send it as `max_completion_tokens`. Some servers know only the
 * older `max_tokens`, and a gateway that adds a `max_tokens` of its own refuses a request holding
 * both. On such a 400 the same request is sent once more with the same limit as `max_tokens`;
 * a 400 comes before anything streams, so the caller sees one request. Any other answer is handed
 * on as it came, the second request's included.
 *
 * To be removed once MMSP's AutoLLMClient takes a `fetch` (or does this itself): until then the
 * SDK's own `fetch` is wrapped on the client MMSP built, through fields neither package declares.
 */
import type { AutoLLMClient } from "@prismshadow/mmsp";

/** Endpoint and model pairs that took `max_tokens` after refusing the default, while the process lives. */
const takesMaxTokens = new Set<string>();

/** Lets a client fall back to `max_tokens`. A client built in another way is left as it is. */
export function withOutputLimitFallback(client: AutoLLMClient, model: string): AutoLLMClient {
  // AutoLLMClient holds the family's client, and that one its SDK.
  const family = (client as unknown as { _client?: { _client?: unknown } })._client;
  const sdk = family?._client as { fetch?: unknown } | null | undefined;
  if (typeof sdk?.fetch !== "function") return client;
  const send = sdk.fetch as typeof fetch;

  sdk.fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const key = JSON.stringify([url instanceof Request ? url.url : String(url), model]);
    if (takesMaxTokens.has(key)) return send(url, renamedLimit(init) ?? init);

    const response = await send(url, init);
    if (response.status !== 400) return response;
    const renamed = renamedLimit(init);
    // The SDK still has to read the body of an answer that is handed on.
    const body =
      renamed &&
      (await response
        .clone()
        .text()
        .catch(() => ""));
    if (!body || !refusesMaxCompletionTokens(body)) return response;

    const second = await send(url, renamed);
    if (second.ok) takesMaxTokens.add(key);
    return second;
  };
  return client;
}

/** The request with its limit as `max_tokens`, nothing else changed; undefined when it has none. */
function renamedLimit(init: RequestInit | undefined): RequestInit | undefined {
  if (typeof init?.body !== "string" || !init.body.includes('"max_completion_tokens"')) {
    return undefined;
  }
  const body = parsed(init.body);
  if (body?.max_completion_tokens === undefined) return undefined;
  const entries = Object.entries(body).map(([name, value]) => [
    name === "max_completion_tokens" ? "max_tokens" : name,
    value,
  ]);
  return { ...init, body: JSON.stringify(Object.fromEntries(entries)) };
}

const UNKNOWN_PARAMETER_CODES: ReadonlySet<unknown> = new Set([
  "unsupported_parameter",
  "unknown_parameter",
]);

/** OpenAI's newer models refuse the other field: "Use 'max_completion_tokens' instead." */
const ASKS_FOR_IT = /\buse\W+(?:the\s+)?(?:parameter\W+)?max_completion_tokens\b/i;

const BOTH_SET =
  /at the same time|simultaneously|mutually exclusive|only one of|(?:not|n't)\b[^.]*\b(?:both|together)\b|\bboth\b[^.]*\b(?:set|specified|provided|present)\b/i;

/**
 * The field itself named as refused, with no more than a few words between the two ("is not allowed
 * to exceed" is about its value), or the older field asked for.
 */
const REFUSED = [
  /(?:\b(?:unsupported|unknown|unrecogni[sz]ed|unexpected)|(?:not|n't)\s+(?:support|accept|allow|recogni[sz]e))(?:\s+(?!(?:use|by|with|to)\b)\w+){0,5}[\s:=([]*["'`]?max_completion_tokens\b/i,
  /\bmax_completion_tokens\b["'`)\]]*\s*:?\s*(?:(?:parameter|argument|field)\s+)?(?:is\s+)?(?:unsupported|unknown|unrecogni[sz]ed|unexpected|not\s+(?:\w+\s+)?(?:supported|allowed|permitted|recogni[sz]ed)\b(?!\s+(?:to|above|over|beyond)\b)|extra inputs)/i,
  /\buse\W+(?:the\s+)?(?:parameter\W+)?max_tokens\W+instead\b/i,
];

/** Whether a 400's body says that `max_completion_tokens` itself, not its value, can't be sent. */
function refusesMaxCompletionTokens(body: string): boolean {
  const answer = parsed(body);
  const error = (parsedObject(answer?.error) ?? answer) as Record<string, unknown> | undefined;
  const message = [error?.message, answer?.error, answer?.detail].find(
    (text) => typeof text === "string",
  ) as string | undefined;
  const text = message ?? (answer === undefined ? body : "");

  if (ASKS_FOR_IT.test(text)) return false;
  if (/\bmax_completion_tokens\b/.test(text) && /\bmax_tokens\b/.test(text) && BOTH_SET.test(text))
    return true;
  const param = error?.param;
  if (typeof param === "string" && param !== "") {
    if (param !== "max_completion_tokens") return false;
    if (UNKNOWN_PARAMETER_CODES.has(error?.code)) return true;
  }
  return REFUSED.some((wording) => wording.test(text));
}

function parsed(json: string): Record<string, unknown> | undefined {
  try {
    return parsedObject(JSON.parse(json));
  } catch {
    return undefined;
  }
}

function parsedObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}
