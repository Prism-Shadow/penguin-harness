/**
 * Who retries a chat turn's request, and what a provider asks about it.
 *
 * The engine's reconnect ladder is the one layer that does: it says each attempt, counts them and
 * can be stopped. The provider SDKs under MMSP would each send a failed request twice more on their
 * own (Google's four times), unseen, so that "attempt 3" was the provider's ninth request, and a
 * wait the provider asked for looked like a slow answer. MMSP has no option for it yet, so their
 * setting is written on the client it built. A request outside the ladder (a title, a described
 * picture, a connection test) has only its SDK's retries and keeps them.
 */
import type { AutoLLMClient } from "@prismshadow/mmsp";

/** Turns the provider SDK's own retries off on a client whose requests the engine retries. */
export function withoutOwnRetries(client: AutoLLMClient): AutoLLMClient {
  // AutoLLMClient holds the family's client, and that one its SDK. Anthropic's and OpenAI's have
  // one setting for every request; Google's takes it with each request to its Interactions API,
  // and retries none of its others.
  const family = (client as unknown as { _client?: { _client?: unknown } })._client;
  const sdk = family?._client as
    { maxRetries?: unknown; interactions?: { create?: unknown } } | null | undefined;
  if (typeof sdk?.maxRetries === "number") sdk.maxRetries = 0;
  const interactions = sdk?.interactions;
  if (typeof interactions?.create === "function") {
    const create = interactions.create.bind(interactions) as (...args: unknown[]) => unknown;
    interactions.create = (params: unknown, options?: object) =>
      create(params, { ...options, maxRetries: 0 });
  }
  return client;
}

/**
 * How long the provider asks to wait before the next request (ms), from the answer it refused one
 * with: the `Retry-After` header (seconds or a date; `retry-after-ms` where it is sent), or
 * Google's `retryDelay` in the body. Undefined when it asks for nothing.
 */
export function askedWaitMs(error: unknown): number | undefined {
  const seen = new Set<unknown>();
  for (let level = error; level instanceof Object && !seen.has(level);) {
    seen.add(level);
    const { headers, message, body, cause } = level as {
      headers?: unknown;
      message?: unknown;
      body?: unknown;
      cause?: unknown;
    };
    const ms = Number(headerOf(headers, "retry-after-ms") ?? NaN);
    if (ms > 0) return ms;
    const after = headerOf(headers, "retry-after");
    if (after !== null) {
      const asked = Number.isNaN(Number(after)) ? Date.parse(after) - Date.now() : +after * 1000;
      if (asked > 0) return asked;
    }
    // One Google client keeps the body beside the message, the other makes it the message.
    const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(`${message} ${body}`);
    if (delay !== null) return Number(delay[1]) * 1000;
    level = cause;
  }
  return undefined;
}

/**
 * What the provider says about sending the refused request again (`x-should-retry`), which its
 * SDK went by; undefined when it says nothing. `level`: one error of a `cause` chain.
 */
export function retryAdvice(level: object): boolean | undefined {
  const said = headerOf((level as { headers?: unknown }).headers, "x-should-retry");
  return said === "true" ? true : said === "false" ? false : undefined;
}

function headerOf(headers: unknown, name: string): string | null {
  if (headers instanceof Headers) return headers.get(name);
  const value = (headers as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === "string" ? value : null;
}
