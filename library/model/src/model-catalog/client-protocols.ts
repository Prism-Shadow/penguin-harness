/**
 * What the UI and host layer need to know about MMSP's clients: which client an entry reaches
 * (MMSP's own routedClientType, passed through), the path that client appends to its base URL,
 * the protocol that carries fast mode on it, and the baseline thinking levels that client can
 * express on the wire when per-model metadata is absent. MMSP's credentials module answers the
 * routing; the catalog keeps no copy of it and adds only what MMSP exports nothing for
 * (CLIENT_PROTOCOLS).
 *
 * A leaf: it imports MMSP's browser-safe credentials module and core's browser-safe interfaces,
 * and nothing of the catalog, so the catalog, the environment-key previews and the browser may
 * all read it.
 */
import { environmentCredential, routedClientType } from "@prismshadow/mmsp/credentials";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import { normalizeThinkingLevels } from "@prismshadow/penguin-core/interfaces";

// MMSP's routing, passed through for browser code that reads the catalog: which client an entry
// reaches (its pinned client type, else its id's family), or null where nothing routes.
export { routedClientType } from "@prismshadow/mmsp/credentials";

/**
 * The wire protocol that carries MMSP's `fast_mode` on a client: `"openai"` for the clients
 * that send `service_tier: "priority"` (the OpenAI protocols, and Google's Interactions API
 * and MiniMax alike), `"anthropic"` for those that send `speed: "fast"` plus the
 * `fast-mode-2026-02-01` beta header. The two differ in what the user must be warned about,
 * not just in wire shape.
 */
export type FastModeProtocol = "openai" | "anthropic";

/**
 * vLLM chat-template profiles mirrored from MMSP's `openai-chat-vllm-adapter` `MODEL_THINKING_PROFILES`
 * (substring-matched on lowercased `modelId` in this exact order). Boolean-only `enable_thinking`
 * templates expose `["none", "medium"]`; `reasoning_effort` templates expose their distinct effort
 * tiers alongside `"none"`; unmatched custom IDs expose `[]` unless overridden on the row.
 */
const VLLM_THINKING_PROFILES: ReadonlyArray<readonly [string, readonly ThinkingLevelName[]]> = [
  ["qwen3.8-flash-next", ["none", "low", "medium", "xhigh"]],
  ["qwen3.8-27b", ["none", "low", "medium", "xhigh"]],
  ["qwen3.6-35b-a3b", ["none", "medium"]],
  ["qwen3.5-0.8b", ["none", "medium"]],
  ["qwen3.5-9b", ["none", "medium"]],
  ["deepseek-v4-flash-vision-exp", ["none", "low", "high", "max"]],
  ["deepseek-v4-pro", ["none", "high", "max"]],
  ["deepseek-v4-flash", ["none", "high", "max"]],
];

/**
 * What the UI and host layer know about each MMSP client, which MMSP exports nothing for: the path
 * it appends to its base URL (the models page's endpoint hint), the protocol that carries
 * `fast_mode` (absent = the client rejects it, or the harness cannot tell what it does with it),
 * and the protocol baseline thinking levels when no explicit `thinking_levels` is stored on the
 * model entry. Keyed by the canonical client type MMSP's routedClientType returns; the catalog test
 * holds it to the client types MMSP's credentials module knows.
 */
export const CLIENT_PROTOCOLS: Readonly<
  Record<
    string,
    {
      path: string;
      fastMode?: FastModeProtocol;
      thinkingLevels: readonly ThinkingLevelName[];
    }
  >
> = {
  "openai-official": {
    path: "/responses",
    fastMode: "openai",
    thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
  },
  "anthropic-official": {
    path: "/v1/messages",
    fastMode: "anthropic",
    thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
  },
  "google-official": {
    path: "/v1beta/interactions",
    fastMode: "openai",
    thinkingLevels: ["low", "medium", "high"],
  },
  "zai-official": {
    path: "/chat/completions",
    thinkingLevels: ["low", "high", "max"],
  },
  "moonshot-official": {
    path: "/chat/completions",
    thinkingLevels: ["none", "low", "high", "max"],
  },
  "deepseek-official": {
    path: "/responses",
    thinkingLevels: ["none", "low", "high", "max"],
  },
  "minimax-official": {
    path: "/responses",
    fastMode: "openai",
    thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
  },
  "openai-responses": {
    path: "/responses",
    fastMode: "openai",
    thinkingLevels: [],
  },
  "openai-chat": { path: "/chat/completions", fastMode: "openai", thinkingLevels: [] },
  "openai-chat-vllm-adapter": {
    path: "/chat/completions",
    fastMode: "openai",
    thinkingLevels: [],
  },
  "openai-embedding": { path: "/embeddings", thinkingLevels: [] },
  "openai-image": { path: "/images/generations", thinkingLevels: [] },
  "openai-speech": { path: "/audio/speech", thinkingLevels: [] },
  "openai-transcription": { path: "/audio/transcriptions", thinkingLevels: [] },
  "deepseek-webtool": { path: "/v1/tools", thinkingLevels: [] },
  "deepseek-speech": { path: "/v1/tools/tts", thinkingLevels: [] },
  "deepseek-transcription": { path: "/v1/tools/asr", thinkingLevels: [] },
  "jina-webtool": { path: "/", thinkingLevels: [] },
  "ant-messages": {
    path: "/v1/messages",
    fastMode: "anthropic",
    thinkingLevels: [],
  },
  "google-genai": {
    path: "/v1beta/models",
    thinkingLevels: [],
  },
  // An MMSP server: the client posts to {base}/stream. It forwards `fast_mode` and
  // `thinking_level` to the server, whose upstream client decides, so uncataloged rows default to
  // `[]` unless the catalog or user explicitly declares the upstream model's supported tiers.
  mmsp: {
    path: "/stream",
    thinkingLevels: [],
  },
};

function isMistralHost(baseUrl?: string): boolean {
  if (!baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "mistral.ai" || host.endsWith(".mistral.ai");
  } catch {
    return false;
  }
}

/**
 * Protocol-baseline thinking levels for a model entry when no explicit `thinking_levels` array is
 * stored on disk, derived from MMSP's routed client type:
 *
 * - Official vendor clients (`openai-official`, `anthropic-official`, `google-official`,
 *   `zai-official`, `moonshot-official`, `deepseek-official`, `minimax-official`) expose their
 *   vendor baseline only when targeting the official default endpoint (no `baseUrl`, or a `baseUrl`
 *   matching MMSP's official default endpoint via `environmentCredential`). When aimed at a custom
 *   third-party proxy `baseUrl`, they return `[]` so relays never receive guessed thinking knobs.
 * - Generic / third-party relay protocols (`openai-chat`, `openai-responses`, `ant-messages`,
 *   `google-genai`, `mmsp`, and unmatched `openai-chat-vllm-adapter`) default to `[]` (opt-in),
 *   except matched vLLM chat-template profiles on `openai-chat-vllm-adapter` and Mistral's
 *   `magistral` models on `mistral.ai`.
 */
export function protocolThinkingLevels(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ThinkingLevelName[] {
  const envClient = typeof process !== "undefined" ? process.env?.CLIENT_TYPE : undefined;
  const named = clientType?.trim() ? clientType : envClient?.trim() ? envClient : null;
  const routed = routedClientType(modelId, named);
  if (routed === null) return [];
  const lower = modelId.trim().toLowerCase();
  if (routed === "openai-chat-vllm-adapter") {
    const matched = VLLM_THINKING_PROFILES.find(([pattern]) => lower.includes(pattern));
    return matched ? [...matched[1]] : [];
  }
  if (routed === "openai-chat" && isMistralHost(baseUrl) && lower.includes("magistral")) {
    return ["low", "high", "xhigh", "max"];
  }
  const levels = CLIENT_PROTOCOLS[routed]?.thinkingLevels;
  if (!levels || levels.length === 0) return [];
  const trimmedBaseUrl = baseUrl?.trim() || undefined;
  if (
    trimmedBaseUrl !== undefined &&
    environmentCredential(routed, trimmedBaseUrl)?.kind !== "env"
  ) {
    return [];
  }
  return [...levels];
}

/**
 * Effective canonically ordered thinking levels for a model row: explicit `thinkingLevels` when
 * stored on the row (including `[]`), otherwise the row's resolved `protocolThinkingLevels`.
 */
export function effectiveThinkingLevels(entry: {
  modelId: string;
  clientType?: string;
  baseUrl?: string;
  thinkingLevels?: readonly ThinkingLevelName[];
}): ThinkingLevelName[] {
  if (entry.thinkingLevels !== undefined) {
    return normalizeThinkingLevels(entry.thinkingLevels);
  }
  return protocolThinkingLevels(entry.modelId, entry.clientType, entry.baseUrl);
}

/**
 * Whether a model can carry fast mode at all, and on which protocol - `undefined` means no.
 *
 * The fast tier is a property of the **client MMSP routes to** (MMSP's routedClientType), never of
 * the catalog row: the registry carries no fast-tier capability flag, but the routing is
 * deterministic, so the answer is too. This reports what the selected client does with the
 * parameter:
 *
 * - maps it -> the protocol, and the toggle may be offered;
 * - raises UnsupportedParameterError (the Z.AI, Moonshot, DeepSeek, google-genai and
 *   embedding clients, and anthropic-official on Bedrock or for the generations that reject
 *   the `speed` parameter) -> `undefined`;
 * - forwards it to an MMSP server, whose upstream client decides what it does with it (mmsp)
 *   -> `undefined`: the harness cannot say on which protocol, or whether at all;
 * - routes nowhere (AutoLLMClient throws for an id it cannot place) -> `undefined` as well,
 *   since a model that cannot run has no fast tier either.
 *
 * A rule rather than a per-model list on purpose: catalog rows added later inherit the right
 * answer without anyone remembering to update a table.
 *
 * `"anthropic"` is reported for every Claude the client serves, including ids outside the
 * research preview's Opus allowlist: Anthropic answers those with a 429 at request time, which
 * is something to warn about before enabling, not grounds to hide the setting.
 *
 * Two runtime inputs stay invisible to a pure function of the config and can still flip the
 * answer: the server's `CLIENT_TYPE` env var names the client for an entry that pins none, and
 * `ANTHROPIC_BASE_URL` supplies the base URL when the entry leaves it blank (so a `bedrock://`
 * there sends Claude to Bedrock, which has no fast tier). Third-party OpenAI-compatible
 * endpoints are a third: they accept `service_tier` and may quietly serve the standard tier.
 * That residue is why llm/generative-model.ts still handles the rejection at runtime.
 */
export function fastModeProtocol(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): FastModeProtocol | undefined {
  // A blank pin is none, which routes by the id.
  const routed = routedClientType(modelId, clientType?.trim() ? clientType : null);
  // Bedrock has no fast tier, and these Claude generations reject the `speed` parameter (MMSP
  // 0.5.2's NO_FAST_MODE); both tests run against what the client was constructed with, as the
  // client's own do.
  if (
    routed === "anthropic-official" &&
    (baseUrl?.startsWith("bedrock://") ||
      ["4-6", "sonnet-5-5", "haiku-5-5", "fable-5-1"].some((generation) =>
        modelId.includes(generation),
      ))
  ) {
    return undefined;
  }
  return routed === null ? undefined : CLIENT_PROTOCOLS[routed]?.fastMode;
}
