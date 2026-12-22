/**
 * Who retries a chat turn's request, and what a provider asks about it.
 *
 * The engine's reconnect ladder is the one layer that does: it says each attempt, counts them and
 * can be stopped. The provider SDKs under MMSP would each send a failed request twice more on their
 * own, unseen, so that "attempt 3" was the provider's ninth request, and a wait the provider
 * asked for looked like a slow answer. MMSP has no option for it yet, so their setting is written
 * on the client it built.
 */
import type { AutoLLMClient } from "@prismshadow/mmsp";

/** Turns the provider SDK's own retries off on a client whose requests the engine retries. */
export function withoutOwnRetries(client: AutoLLMClient): AutoLLMClient {
  // AutoLLMClient holds the family's client, and that one its SDK (Anthropic, OpenAI); a family
  // without an SDK that retries has no such setting.
  const family = (client as unknown as { _client?: { _client?: unknown } })._client;
  const sdk = family?._client as { maxRetries?: unknown } | null | undefined;
  if (typeof sdk?.maxRetries === "number") sdk.maxRetries = 0;
  return client;
}

/**
 * How long the provider asks to wait before the next request (ms), from the answer it refused one
 * with: the `Retry-After` header (seconds or a date; `retry-after-ms` where it is sent), or
 * Google's `retryDelay` in the body. Undefined when it asks for nothing.
 */
export function askedWaitMs(error: unknown): number | undefined {
  const seen = new Set<unknown>();
  for (let level = error; level instanceof Object && !seen.has(level); ) {
    seen.add(level);
    const { headers, message, cause } = level as {
      headers?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const ms = Number(headerOf(headers, "retry-after-ms") ?? NaN);
    if (ms > 0) return ms;
    const after = headerOf(headers, "retry-after");
    if (after !== null) {
      const asked = Number.isNaN(Number(after)) ? Date.parse(after) - Date.now() : +after * 1000;
      if (asked > 0) return asked;
    }
    const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(String(message ?? ""));
    if (delay !== null) return Number(delay[1]) * 1000;
    level = cause;
  }
  return undefined;
}

function headerOf(headers: unknown, name: string): string | null {
  if (headers instanceof Headers) return headers.get(name);
  const value = (headers as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === "string" ? value : null;
}
