/**
 * What every generation of the platform in this process must share: which refresh is under way,
 * the secrets a refresh or a sign-out replaced, and what a server last answered without a sign-in.
 *
 * A hot update leaves Sessions alive that still call into the generation before it, so a map of
 * either generation's own would let the two spend one refresh token twice. The registry symbol is
 * the same in every copy of this module; its version changes with the shape below.
 */
import type { OAuthClient } from "./protocol.js";
import type { McpCredentialRow, McpCredentialTokens } from "./repos/mcp-credentials.js";

export interface Observation {
  /** What the server answered without a credential. */
  answer: "asks" | "open" | "silent";
  at: number;
  scope?: string;
  resourceMetadataUrl?: string;
}

/** Tokens of a renewal that the database did not take, and the credential they go over. */
export interface UnsavedTokens {
  over: McpCredentialRow;
  tokens: McpCredentialTokens;
  client: OAuthClient;
}

/** The maps from `refreshing` to `unsaved` go by the single sign-in, the others by the server. */
export interface SharedState {
  refreshing: Map<string, Promise<void>>;
  /** When a credential was last renewed: a token refused right after that ends the sign-in. */
  renewedAt: Map<string, number>;
  /** When a renewal last failed for a reason that may pass. */
  failedAt: Map<string, number>;
  /** When a renewal was last refused because the authorization server doesn't take the client. */
  clientRefusedAt: Map<string, number>;
  unsaved: Map<string, UnsavedTokens>;
  /** Secrets that were replaced or dropped; a result may still repeat them. */
  spent: Map<string, string[]>;
  observed: Map<string, Observation>;
  /** The id of the last sign-in at a server that is over. */
  lastSignIn: Map<string, string>;
}

const STATE = Symbol.for("penguin.mcp-oauth.state.v4");

export function sharedState(): SharedState {
  const holder = globalThis as { [STATE]?: SharedState };
  return (holder[STATE] ??= {
    refreshing: new Map(),
    renewedAt: new Map(),
    failedAt: new Map(),
    clientRefusedAt: new Map(),
    unsaved: new Map(),
    spent: new Map(),
    observed: new Map(),
    lastSignIn: new Map(),
  });
}

const MAX_SPENT = 16;

export function rememberSpent(id: string, secrets: readonly (string | null | undefined)[]): void {
  const { spent } = sharedState();
  const kept = new Set(spent.get(id) ?? []);
  for (const secret of secrets) if (secret) kept.add(secret);
  if (kept.size > 0) spent.set(id, [...kept].slice(-MAX_SPENT));
}
