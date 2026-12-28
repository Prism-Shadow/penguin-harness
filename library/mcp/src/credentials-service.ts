/**
 * The credentials a running Session's MCP requests use. The host keeps them; what crosses into a
 * Session is one access token at a time.
 *
 * A token is renewed half a minute before it expires, or when the server refuses it. A refresh
 * token is often good for one use, so a renewal runs once per credential however many Sessions
 * ask: they wait for the same one, in this process (shared-state.ts), and its result is written
 * only over the credential it started from. A renewal that was sent is never cancelled, and its
 * tokens are stored before anyone uses them. Only an answer that the grant or the client is gone
 * ends the sign-in; anything else may pass, and the next request tries again.
 */
import { computeScopeUnion, refreshAuthorization } from "@modelcontextprotocol/client";
import type { OAuthTokens } from "@modelcontextprotocol/client";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { canonicalUrl } from "./entry.js";
import { GuardedFetch, REFRESH_TIMEOUT_MS } from "./guarded-fetch.js";
import { McpCredentials } from "./mcp.js";
import type { McpChallenge, McpEntryAddress, McpServerRef } from "./mcp.js";
import { revoke } from "./protocol.js";
import type {
  McpCredentialKey,
  McpCredentialRow,
  McpCredentialsRepo,
  McpCredentialTokens,
} from "./repos/mcp-credentials.js";
import { missingScopes } from "./scopes.js";
import { rememberSpent, sharedState, type Observation } from "./shared-state.js";
import { isGrantGone, isUnknownClient } from "./sign-in-error.js";
import type { McpSignInState } from "./types.js";

const RENEW_BEFORE_MS = 30_000;
/** A renewed token refused within this time was refused on its own account, not because it is old. */
const REFUSED_AT_ONCE_MS = 60_000;

/** An expired token could not be renewed just now; the sign-in itself still stands. */
export class McpCredentialUnavailableError extends Error {
  readonly code = "mcp_credential_unavailable";
  override readonly name = "McpCredentialUnavailableError";
  constructor() {
    super("The sign-in could not be renewed just now. Try again in a moment.");
  }
}

export interface McpCredentialsDeps {
  repo: McpCredentialsRepo;
  /** The data root: tells apart the stores of two servers in one process. */
  root: string;
  fetch?: GuardedFetch;
  clock?: Clock;
}

/** A token response in the form it is stored in. */
export function storedTokens(
  tokens: OAuthTokens,
  asked: string | null,
  now: number,
): McpCredentialTokens {
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    accessExpiresAt:
      tokens.expires_in !== undefined
        ? new Date(now + tokens.expires_in * 1000).toISOString()
        : null,
    // An authorization server may leave the scope out when it granted what was asked.
    scope: tokens.scope ?? asked,
  };
}

export class McpCredentialsService implements McpCredentials {
  private readonly repo: McpCredentialsRepo;
  private readonly root: string;
  private readonly fetch: GuardedFetch;
  private readonly clock: Clock;

  constructor(deps: McpCredentialsDeps) {
    this.repo = deps.repo;
    this.root = deps.root;
    this.fetch = deps.fetch ?? new GuardedFetch();
    this.clock = deps.clock ?? systemClock;
  }

  /** The key of a credential in the state every generation shares. */
  id(key: McpCredentialKey): string {
    return JSON.stringify([this.root, key.projectId, key.agentId, key.server]);
  }

  /** The credential of exactly this server: same address and, when the entry names one, same issuer. */
  private bound(ref: McpServerRef): McpCredentialRow | undefined {
    const row = this.repo.get(ref);
    if (row === undefined || row.serverUrl !== canonicalUrl(ref.url)) return undefined;
    return ref.issuer !== undefined && ref.issuer !== row.issuer ? undefined : row;
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private expiresIn(row: McpCredentialRow): number {
    return row.accessExpiresAt === null
      ? Number.POSITIVE_INFINITY
      : Date.parse(row.accessExpiresAt) - this.now();
  }

  async token(ref: McpServerRef): Promise<string | undefined> {
    const row = this.bound(ref);
    if (row === undefined || row.accessToken === null) return undefined;
    if (this.expiresIn(row) > RENEW_BEFORE_MS) return row.accessToken;
    if (row.refreshToken === null) {
      if (this.expiresIn(row) > 0) return row.accessToken;
      this.end(row);
      return undefined;
    }
    try {
      await this.renew(row);
    } catch (err) {
      if (this.expiresIn(row) > 0) return row.accessToken;
      throw err;
    }
    return this.bound(ref)?.accessToken ?? undefined;
  }

  async refused(ref: McpServerRef, challenge: McpChallenge): Promise<boolean> {
    const row = this.bound(ref);
    if (row === undefined || row.accessToken === null) {
      this.observe(ref, {
        answer: "asks",
        at: this.now(),
        ...(challenge.scope !== undefined ? { scope: challenge.scope } : {}),
        ...(challenge.resourceMetadataUrl !== undefined
          ? { resourceMetadataUrl: challenge.resourceMetadataUrl }
          : {}),
      });
      return false;
    }
    // Another request had this answer first and the token was replaced meanwhile.
    if (challenge.token !== row.accessToken) return true;
    const renewed = sharedState().renewedAt.get(this.id(ref));
    const atOnce = renewed !== undefined && this.now() - renewed < REFUSED_AT_ONCE_MS;
    if (row.refreshToken === null || atOnce) {
      this.end(row);
      return false;
    }
    await this.renew(row);
    return this.bound(ref)?.accessToken != null;
  }

  scopeRefused(ref: McpServerRef, challenge: McpChallenge): void {
    const row = this.bound(ref);
    if (row === undefined || missingScopes(challenge.scope, row.scope).length === 0) return;
    const wanted = computeScopeUnion(row.wantedScope ?? undefined, challenge.scope);
    if (wanted !== undefined && wanted !== row.wantedScope) this.repo.want(ref, wanted);
  }

  secrets(ref: McpServerRef): string[] {
    const row = this.repo.get(ref);
    const current = [row?.accessToken, row?.refreshToken, row?.client.client_secret];
    const spent = sharedState().spent.get(this.id(ref)) ?? [];
    return [...new Set([...current, ...spent])].filter((s): s is string => Boolean(s));
  }

  state(ref: McpServerRef): McpSignInState {
    const row = this.bound(ref);
    if (row === undefined) {
      const seen = this.observed(ref);
      if (seen === undefined) return "unchecked";
      return seen.answer === "asks"
        ? "sign_in"
        : seen.answer === "open"
          ? "not_needed"
          : "unreachable";
    }
    if (row.ended) return "sign_in_again";
    if (this.expiresIn(row) > 0) return "connected";
    if (row.refreshToken === null) return "sign_in_again";
    return sharedState().failedAt.has(this.id(ref)) ? "unreachable" : "connected";
  }

  /** The stored credential behind {@link state}, for what the person is shown of it. */
  current(ref: McpServerRef): McpCredentialRow | undefined {
    return this.bound(ref);
  }

  /** What the server was last seen to answer without a credential, at this very address. */
  observed(ref: McpServerRef): Observation | undefined {
    return sharedState().observed.get(this.observationId(ref));
  }

  observe(ref: McpServerRef, seen: Observation): void {
    sharedState().observed.set(this.observationId(ref), seen);
  }

  private observationId(ref: McpServerRef): string {
    return JSON.stringify([this.id(ref), canonicalUrl(ref.url)]);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    for (const row of this.repo.listByAgent(projectId, agentId)) this.forget(row);
  }

  prune(projectId: string, agentId: string, entries: McpEntryAddress[]): void {
    const addresses = new Map(entries.map(({ name, url }) => [name, url]));
    for (const row of this.repo.listByAgent(projectId, agentId)) {
      const url = addresses.get(row.server);
      if (url == null || canonicalUrl(url) !== row.serverUrl) this.forget(row);
    }
  }

  /** Signs out: gone from here at once, and the authorization server is told after that. */
  forget(row: McpCredentialRow): void {
    const id = this.id(row);
    rememberSpent(id, [row.accessToken, row.refreshToken, row.client.client_secret]);
    this.repo.delete(row);
    sharedState().renewedAt.delete(id);
    sharedState().failedAt.delete(id);
    // The next sign-in registers anew: the way out when a server has forgotten this client.
    if (!this.repo.clientInUse(row.issuer, row.client.client_id)) {
      this.repo.dropRegistration(row.issuer, row.client.client_id);
    }
    this.revokeQuietly(row, row);
  }

  /** What a finished sign-in replaces leaves the record of renewals clean. */
  renewedBySignIn(key: McpCredentialKey): void {
    sharedState().renewedAt.delete(this.id(key));
    sharedState().failedAt.delete(this.id(key));
  }

  private revokeQuietly(
    row: McpCredentialRow,
    tokens: Pick<McpCredentialTokens, "refreshToken"> & { accessToken: string | null },
  ): void {
    const token =
      tokens.refreshToken !== null
        ? ({ value: tokens.refreshToken, hint: "refresh_token" } as const)
        : tokens.accessToken !== null
          ? ({ value: tokens.accessToken, hint: "access_token" } as const)
          : null;
    if (token === null) return;
    void this.fetch
      .policy(row.serverUrl)
      .then((policy) => revoke(row.metadata, row.client, token, this.fetch.for(policy)))
      .catch(() => {
        // Best effort: the credential is gone from here whatever the authorization server says.
      });
  }

  private end(row: McpCredentialRow): void {
    if (this.repo.end(row, this.clock.now().toISOString())) {
      rememberSpent(this.id(row), [row.accessToken, row.refreshToken]);
      sharedState().failedAt.delete(this.id(row));
    }
  }

  /** Renews a credential, or waits for whoever is renewing it. Rejects when that failed for now. */
  private renew(seen: McpCredentialRow): Promise<void> {
    const { refreshing } = sharedState();
    const id = this.id(seen);
    const running = refreshing.get(id);
    if (running !== undefined) return running;
    const job = this.renewNow(id, seen).finally(() => refreshing.delete(id));
    refreshing.set(id, job);
    return job;
  }

  private async renewNow(id: string, seen: McpCredentialRow): Promise<void> {
    // Someone may have renewed it, signed in again or signed out since the caller read it.
    const row = this.repo.get(seen);
    if (row === undefined || row.version !== seen.version || row.refreshToken === null) return;
    let tokens: McpCredentialTokens;
    try {
      const policy = await this.fetch.policy(row.serverUrl);
      const answer = await refreshAuthorization(row.issuer, {
        metadata: row.metadata,
        clientInformation: row.client,
        refreshToken: row.refreshToken,
        resource: row.resource,
        fetchFn: this.fetch.for(policy, { timeoutMs: REFRESH_TIMEOUT_MS }),
      });
      tokens = storedTokens(answer, row.scope, this.now());
    } catch (err) {
      if (isUnknownClient(err)) this.repo.dropRegistration(row.issuer, row.client.client_id);
      if (isGrantGone(err)) {
        this.end(row);
        return;
      }
      sharedState().failedAt.set(id, this.now());
      throw new McpCredentialUnavailableError();
    }
    if (this.repo.replaceTokens(row, tokens, this.clock.now().toISOString())) {
      rememberSpent(id, [row.accessToken, row.refreshToken]);
      sharedState().renewedAt.set(id, this.now());
      sharedState().failedAt.delete(id);
      return;
    }
    // Signed out, or signed in again, while the answer was on its way: these tokens are nobody's.
    rememberSpent(id, [tokens.accessToken, tokens.refreshToken]);
    if (tokens.refreshToken !== row.refreshToken) this.revokeQuietly(row, tokens);
  }
}
