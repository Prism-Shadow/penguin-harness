/**
 * An OpenAI-compatible endpoint may know the output limit only as `max_tokens`, while MMSP's Chat
 * Completions clients send `max_completion_tokens`; a gateway that adds a `max_tokens` of its own
 * refuses both together. When a 400 names the field, the same request is sent once more with the
 * limit under the older name. Nothing has streamed by then, so the caller sees one request.
 *
 * MMSP takes no `fetch`, so the one of the SDK inside its client is wrapped. This file goes once
 * MMSP takes one, or falls back itself.
 */
import type { AutoLLMClient } from "@prismshadow/mmsp";

const FIELD = "max_completion_tokens";

/** Endpoint and model pairs that took `max_tokens`, for as long as the process lives. */
const takesOlderName = new Set<string>();

export function withOutputLimitFallback(client: AutoLLMClient, model: string): AutoLLMClient {
  // AutoLLMClient holds the protocol's client, and that one its SDK.
  const { _client: protocol } = client as unknown as { _client?: { _client?: unknown } };
  const sdk = protocol?._client as { fetch?: typeof fetch } | undefined;
  const send = sdk?.fetch;
  if (sdk === undefined || typeof send !== "function") return client;

  sdk.fetch = async (url, init) => {
    const pair = `${String(url)} ${model}`;
    if (takesOlderName.has(pair)) return send(url, withOlderName(init) ?? init);

    const first = await send(url, init);
    if (!(await refusesField(first))) return first;
    const older = withOlderName(init);
    if (older === undefined) return first;

    const second = await send(url, older);
    // Asked for the field after all: the first answer was about its value.
    if (await refusesField(second)) return first;
    if (second.ok) takesOlderName.add(pair);
    return second;
  };
  return client;
}

/** Whether the endpoint answered 400 and named the field. The answer can still be read after it. */
async function refusesField(response: Response): Promise<boolean> {
  return response.status === 400 && (await response.clone().text()).includes(FIELD);
}

/** The request with its limit as `max_tokens`; undefined when it has none. */
function withOlderName(init: RequestInit | undefined): RequestInit | undefined {
  if (typeof init?.body !== "string") return undefined;
  const { [FIELD]: limit, ...rest } = JSON.parse(init.body) as Record<string, unknown>;
  return limit === undefined
    ? undefined
    : { ...init, body: JSON.stringify({ ...rest, max_tokens: limit }) };
}
