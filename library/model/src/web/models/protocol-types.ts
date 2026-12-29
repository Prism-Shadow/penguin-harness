/**
 * The protocols a custom provider's models can speak, and what a dialog shows and sends of them.
 * The probing is the server's (protocol-detect.ts).
 */
import { modelCalledKeyless, modelEnvironment, providerInfo } from "../../model-catalog/index";
import type { ModelEnvironment } from "../../model-catalog/index";
import type { ProviderConnectionShape } from "@prismshadow/penguin-core/model-connection";
import { PROTOCOL_CLIENT_TYPES, type ProtocolClientType } from "@prismshadow/penguin-web/internal";

export { PROTOCOL_CLIENT_TYPES, type ProtocolClientType };

/**
 * Older spellings MMSP still routes, shown as the protocol they name and never rewritten unasked.
 */
const PROTOCOL_ALIASES: Readonly<Record<string, ProtocolClientType>> = {
  openai: "openai-chat",
  "gemini-generate-content": "google-genai",
};

/**
 * What a custom-like group speaks when nothing decides it: the most widely served protocol. Nothing
 * is read from the model's id there.
 */
export const DEFAULT_CUSTOM_CLIENT_TYPE = "openai-chat";

/**
 * Whether the picker can show it: one of its protocols, an older spelling of one, or none. Any
 * other is only named, since a picker would rewrite it.
 */
export function isGenericProtocolClientType(clientType: string): boolean {
  const t = clientType.trim().toLowerCase();
  return (
    t === "" ||
    Object.hasOwn(PROTOCOL_ALIASES, t) ||
    (PROTOCOL_CLIENT_TYPES as readonly string[]).includes(t)
  );
}

/** The picker's value; null while nothing is chosen, which must not look like a default. */
export function protocolSelectorValue(clientType: string): ProtocolClientType | null {
  const t = clientType.trim().toLowerCase();
  if (t === "") return null;
  const picked = PROTOCOL_CLIENT_TYPES.find((p) => p === t);
  if (picked !== undefined) return picked;
  return Object.hasOwn(PROTOCOL_ALIASES, t) ? PROTOCOL_ALIASES[t]! : "openai-chat";
}

/** A base URL detection can probe: absolute http(s) (mirrors the server-side check; anything else 400s). */
export function detectableBaseUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** A group whose models pick their own protocol: `custom`, and every one a person added. */
export function isCustomLikeGroup(provider: string): boolean {
  return provider === "custom" || providerInfo(provider) === undefined;
}

/** What a row without a protocol of its own follows: its group's, or none. */
export interface InheritedProtocol {
  clientType?: string | undefined;
}

/**
 * The protocol a row stores: its own, or none, which follows its group. A custom-like one with
 * nothing to follow stores the default: MMSP would else route it by its id, to a vendor's own
 * service or to no client at all. A save detects it first; the other actions rely on this.
 */
export function protocolForPersist(
  provider: string,
  clientType: string,
  inherited: InheritedProtocol = {},
): string {
  const t = clientType.trim();
  if (t !== "") return t;
  if (inherited.clientType?.trim()) return "";
  return isCustomLikeGroup(provider) ? DEFAULT_CUSTOM_CLIENT_TYPE : "";
}

/**
 * Whether a save must ask the endpoint first: a custom-like model without a protocol, own or
 * inherited. A wrong guess would show much later, as a failing session. The other actions never
 * probe.
 */
export function needsProtocolDetectOnSave(
  action: string,
  provider: string,
  clientType: string,
  inherited: InheritedProtocol = {},
): boolean {
  return (
    action === "save" &&
    isCustomLikeGroup(provider) &&
    clientType.trim() === "" &&
    !inherited.clientType?.trim()
  );
}

/**
 * The variables a blank key would be read from, for the entry as drafted: the catalog's
 * modelEnvironment, which the server's own preview reads too. A custom-like draft without a
 * protocol is read as the one it will be saved with.
 */
export function envHintFor(
  provider: string,
  modelId: string,
  clientType: string,
  baseUrl: string,
  group?: ProviderConnectionShape,
): ModelEnvironment {
  return modelEnvironment(draftEntry(provider, modelId, clientType, baseUrl, group), group);
}

/** Whether it is called without a key (an open MMSP or vLLM server). */
export function keylessFor(
  provider: string,
  modelId: string,
  clientType: string,
  baseUrl: string,
  group?: ProviderConnectionShape,
): boolean {
  return modelCalledKeyless(draftEntry(provider, modelId, clientType, baseUrl, group), group);
}

/** The draft as the catalog reads a row: its id, the protocol it will be saved with, its URL. */
function draftEntry(
  provider: string,
  modelId: string,
  clientType: string,
  baseUrl: string,
  group: ProviderConnectionShape | undefined,
) {
  return {
    provider,
    modelId: modelId.trim(),
    clientType:
      protocolForPersist(provider, clientType, { clientType: group?.clientType }) || undefined,
    baseUrl: baseUrl.trim() || undefined,
  };
}

/**
 * Monospace display width in `ch` units, counting wide (CJK) glyphs as two. The base URL
 * input reserves right padding for whatever the suffix renders; `.length` is exact for the
 * ASCII protocol paths but halves the reservation for a localized placeholder, which would
 * let the typed URL slide under it.
 */
export function displayWidthCh(text: string): number {
  let width = 0;
  for (const ch of text) width += ch.codePointAt(0)! > 0x2e7f ? 2 : 1;
  return width;
}
