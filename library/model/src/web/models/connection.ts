/**
 * A model's connection: what it stores itself and what it follows of its provider's. Worked out
 * with core's effectiveConnection, as the server does, so that a draft and the server's answer
 * never disagree. The file is the only source, never the catalog.
 */
import {
  effectiveConnection,
  groupKeyReaches,
  type EffectiveConnection,
  type ProviderConnectionShape,
} from "@prismshadow/penguin-core/model-connection";
import type {
  CredentialInfo,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";

/** Every group's stored connection, keyed by provider id (`ModelsResponse.providers`). */
export type ProviderConnections = Readonly<Record<string, ProviderConnectionDto>>;

/** The key's mask stands in for the key, which the page never holds. */
export function groupShape(
  group: ProviderConnectionDto | undefined,
): ProviderConnectionShape | undefined {
  if (group === undefined) return undefined;
  return { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked };
}

/**
 * What a row that stores nothing but `ownBaseUrl` would be used with. The URL decides only whether
 * the provider's key reaches it: never on another origin.
 */
export function inheritedConnection(
  provider: string,
  modelId: string,
  group: ProviderConnectionDto | undefined,
  ownBaseUrl = "",
): EffectiveConnection {
  const shape = groupShape(group);
  // The row's own base URL only steers the key: what a blank base URL field follows is the group's.
  const lent =
    shape !== undefined && !groupKeyReaches(ownBaseUrl, shape.baseUrl)
      ? { ...shape, apiKey: undefined }
      : shape;
  return effectiveConnection({ provider, modelId: modelId.trim() }, lent);
}

/** Whether the provider's key is not sent to this address, another origin than its own. */
export function groupKeyMissesRow(
  ownBaseUrl: string,
  group: ProviderConnectionDto | undefined,
): boolean {
  return Boolean(group?.apiKeyMasked) && !groupKeyReaches(ownBaseUrl, group?.baseUrl);
}

/** The provider's connection as the server will store it, for rows written in the same request. */
export function applyProviderUpdate(
  group: ProviderConnectionDto | undefined,
  update: ProviderConnectionUpdate,
): ProviderConnectionDto {
  const next: ProviderConnectionDto = { ...(group ?? {}) };
  if (update.baseUrl === null || update.baseUrl?.trim() === "") delete next.baseUrl;
  else if (update.baseUrl !== undefined) next.baseUrl = update.baseUrl.trim();
  if (update.clientType === null || update.clientType?.trim() === "") delete next.clientType;
  else if (update.clientType !== undefined) next.clientType = update.clientType.trim();
  if (update.clearApiKey) delete next.apiKeyMasked;
  // Only its presence is read here; the server sends the real mask back with the response.
  if (update.apiKey?.trim()) next.apiKeyMasked = "…";
  return next;
}

/** A row as far as its key is concerned (the page's row state is a superset). */
export interface RowKeyLike {
  provider: string;
  modelId: string;
  /** A key typed into the dialog and not saved yet. */
  apiKeyInput: string;
  /** The dialog's "clear the stored key" box: drops the row's OWN key only. */
  clearApiKey: boolean;
  /** The row's own base URL (as typed, in the dialog): it decides whether the group's key reaches it. */
  baseUrl?: string | undefined;
  /** The row's own stored key, masked. */
  credential?: CredentialInfo | undefined;
  /** The environment's, masked; the server reports it only where it would be used. */
  envKeyMasked?: string | undefined;
}

/** Where the key a row uses comes from. `typed` is a key in the dialog that is not saved yet. */
export type RowKeySource = "typed" | "model" | "provider" | "env" | "none";

/**
 * The key it is used with, in the server's own order with a draft's in front: typed, its own, its
 * provider's where that reaches it, the environment's. A typed one has no mask yet.
 */
export function rowKey(
  row: RowKeyLike,
  group: ProviderConnectionDto | undefined,
): { source: RowKeySource; masked?: string } {
  if (row.apiKeyInput.trim() !== "") return { source: "typed" };
  const own = row.credential?.apiKeyMasked;
  if (own && !row.clearApiKey) return { source: "model", masked: own };
  const inherited = inheritedConnection(row.provider, row.modelId, group, row.baseUrl);
  if (inherited.apiKeySource === "provider") {
    return { source: "provider", masked: inherited.apiKey };
  }
  if (row.envKeyMasked) return { source: "env", masked: row.envKeyMasked };
  return { source: "none" };
}
