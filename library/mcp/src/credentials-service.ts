/**
 * The credentials a running Session's MCP requests use. The host keeps them; what crosses into a
 * Session is one access token at a time.
 *
 * A token is renewed half a minute before it expires, or when the server refuses it. A refresh
 * token is often good for one use, and a second use can end the whole grant: so a sign-in is
 * renewed once at a time however many Sessions ask, a renewal that was sent is never cancelled, it
 * is sent only while the database takes writes, and its tokens are stored before anyone uses them.
 *
 * An answer that the grant is gone, or that the client isn't known any more, ends the sign-in.
 * Anything else may pass, and the next request tries again.
 */
import {
  computeScopeUnion,
  OAuthError,
  OAuthErrorCode,
  refreshAuthorization,
} from "@modelcontextprotocol/client";
import { SIGN_IN_REQUIRED, type McpServerAuth } from "@prismshadow/penguin-core";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { canonicalUrl, sameIssuer, type readMcpEntries } from "./entry.js";
import { McpCredentials } from "./mcp.js";
import { missingScopes, revoke, splitScopes, storedTokens } from "./protocol.js";
import type {
  McpCredentialRow,
  McpCredentialsRepo,
  McpCredentialTokens,
} from "./repos/mcp-credentials.js";
import { REFRESH_TIMEOUT_MS, signInFetch, type Lookup } from "./sign-in-fetch.js";

const RENEW_BEFORE_MS = 30_000;
/** A renewed token refused within this time was refused on its own account, not because it is old. */
const REFUSED_AT_ONCE_MS = 60_000;

/** What a sign-in may be asked for beyond what it has. The server writes it, call by call. */
const MAX_WANTED_SCOPES = 50;
const MAX_WANTED_LENGTH = 4_000;

/** What ends a sign-in when a refresh is answered with it. */
const ENDS_SIGN_IN: readonly string[] = [
  OAuthErrorCode.InvalidGrant,
  OAuthErrorCode.InvalidClient,
  OAuthErrorCode.UnauthorizedClient,
];

/**
 * The renewals under way, by sign-in. For the whole process: a hot update leaves Sessions alive
 * that still call into the generation before it, and with a map of its own each generation would
 * spend the same refresh token.
 */
const RENEWALS = Symbol.for("penguin.mcp-oauth.renewals.v1");
const renewals = ((globalThis as { [RENEWALS]?: Map<string, Promise<void>> })[RENEWALS] ??=
  new Map());

export interface McpCredentialsDeps {
  repo: McpCredentialsRepo;
  /** The Agent's saved entries, vault references filled in. */
  entries(projectId: string, agentId: string): Promise<ReturnType<typeof readMcpEntries>>;
  clock?: Clock;
  lookup?: Lookup;
}

/** Whether a credential is for exactly this server: same address and, when the entry names one, same issuer. */
function isFor(
  row: McpCredentialRow,
  { name, url, issuer }: { name: string; url: string; issuer?: string },
): boolean {
  if (row.server !== name || row.serverUrl !== canonicalUrl(url)) return false;
  return issuer === undefined || sameIssuer(issuer, row.issuer);
}

export class McpCredentialsService implements McpCredentials {
  private readonly clock: Clock;

  constructor(private readonly deps: McpCredentialsDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  /** The credential of exactly this server, see `isFor`. */
  current(
    agent: { projectId: string; agentId: string },
    server: { name: string; url: string; issuer?: string },
  ): McpCredentialRow | undefined {
    const row = this.deps.repo.get({ ...agent, server: server.name });
    return row !== undefined && isFor(row, server) ? row : undefined;
  }

  authFor(
    agent: { projectId: string; agentId: string },
    server: { name: string; url: string; issuer?: string },
  ): McpServerAuth {
    const signInId = this.current(agent, server)?.signInId;
    /** The credential of this very sign-in: the next one may be another account's. */
    const own = () => {
      const row = this.current(agent, server);
      if (row?.signInId === signInId) return row;
      throw new Error("The sign-in to this server has changed. Try again.");
    };
    return {
      identity: signInId ?? "nobody",
      token: async () => {
        const row = own();
        if (row !== undefined) await this.freshen(row);
        return own()?.accessToken ?? undefined;
      },
      onUnauthorized: async (refused) => {
        const row = own();
        // Else another request had this answer first, and the token was replaced meanwhile.
        if (row !== undefined && row.accessToken === refused) await this.replace(row);
        if ((own()?.accessToken ?? undefined) !== undefined) return;
        const reason = "the Project owner has to sign in to this server in the Agent's settings";
        throw Object.assign(new Error(reason), { code: SIGN_IN_REQUIRED });
      },
      onInsufficientScope: (scope) => {
        const row = this.current(agent, server);
        if (row?.signInId !== signInId || row === undefined) return;
        if (missingScopes(scope, row.scope).length === 0) return;
        const wanted = computeScopeUnion(row.wantedScope ?? undefined, scope)!;
        // Too much: what was asked for before stays.
        if (wanted.length > MAX_WANTED_LENGTH) return;
        if (splitScopes(wanted).length > MAX_WANTED_SCOPES) return;
        this.deps.repo.want(row, wanted);
      },
    };
  }

  private expiresIn({ accessExpiresAt }: McpCredentialRow): number {
    if (accessExpiresAt === null) return Number.POSITIVE_INFINITY;
    return Date.parse(accessExpiresAt) - this.clock.now().getTime();
  }

  /** Renews a token that is about to expire. One that still works serves this request meanwhile. */
  private async freshen(row: McpCredentialRow): Promise<void> {
    const left = this.expiresIn(row);
    if (row.accessToken === null || left > RENEW_BEFORE_MS) return;
    if (row.refreshToken === null) {
      if (left <= 0) this.deps.repo.end(row);
      return;
    }
    const renewal = this.renew(row);
    if (left <= 0) await renewal;
    else renewal.catch(() => undefined);
  }

  /** Replaces a token that the server refused, or ends the sign-in when that can't help. */
  private async replace(row: McpCredentialRow): Promise<void> {
    const age = this.clock.now().getTime() - Date.parse(row.refreshedAt ?? "");
    // A clock that was set back has the last renewal lie ahead, which says nothing.
    const isNew = age >= 0 && age < REFUSED_AT_ONCE_MS;
    const isBeingRenewed = renewals.has(row.signInId);
    if (row.refreshToken === null || (isNew && !isBeingRenewed)) this.deps.repo.end(row);
    else await this.renew(row);
  }

  /** Renews a credential, or waits for whoever is renewing it. Rejects when that failed for now. */
  private renew(row: McpCredentialRow): Promise<void> {
    const running = renewals.get(row.signInId);
    if (running !== undefined) return running;
    const job = this.renewNow(row)
      .catch(() => {
        throw new Error("The sign-in could not be renewed just now. Try again in a moment.");
      })
      .finally(() => renewals.delete(row.signInId));
    renewals.set(row.signInId, job);
    return job;
  }

  private async renewNow(seen: McpCredentialRow): Promise<void> {
    const { repo, lookup } = this.deps;
    const row = repo.get(seen);
    // Someone renewed it, signed in again or signed out since the caller read it.
    if (row?.signInId !== seen.signInId || row.accessToken !== seen.accessToken) return;
    repo.requireWritable(row);
    let tokens: McpCredentialTokens;
    try {
      const answer = await refreshAuthorization(row.issuer, {
        metadata: row.metadata,
        clientInformation: row.client,
        refreshToken: row.refreshToken!,
        resource: row.resource,
        // The issuer passed the rule for addresses at the sign-in, or the entry names it.
        fetchFn: signInFetch(
          { url: row.serverUrl, issuer: row.issuer },
          { timeoutMs: REFRESH_TIMEOUT_MS, ...(lookup !== undefined ? { lookup } : {}) },
        ),
      });
      tokens = storedTokens(answer, row.scope, this.clock.now());
    } catch (err) {
      if (!(err instanceof OAuthError) || !ENDS_SIGN_IN.includes(err.code)) throw err;
      repo.end(row);
      return;
    }
    // Signed out, or signed in again, while the answer was on its way: these tokens are nobody's.
    if (!repo.replaceTokens(row, tokens, this.clock.now().toISOString())) {
      this.giveBack(row, tokens);
    }
  }

  async prune(projectId: string, agentId: string): Promise<void> {
    const rows = this.deps.repo.listByAgent(projectId, agentId);
    if (rows.length === 0) return;
    const { entries, waiting } = await this.deps.entries(projectId, agentId);
    for (const row of rows) {
      const isKept = entries.some((entry) => isFor(row, entry));
      if (!isKept && !waiting.includes(row.server)) this.forget(row);
    }
  }

  deleteByAgent(projectId: string, agentId: string): void {
    for (const row of this.deps.repo.listByAgent(projectId, agentId)) this.forget(row);
  }

  /** Signs out: gone from here at once, and the authorization server is told after that. */
  forget(row: McpCredentialRow): void {
    this.deps.repo.delete(row);
    this.giveBack(row, row);
  }

  /** Tells the authorization server that tokens are no longer wanted. Not waited for. */
  giveBack(
    issued: Pick<McpCredentialRow, "serverUrl" | "issuer" | "metadata" | "client">,
    tokens: McpCredentialTokens,
  ): void {
    const { lookup } = this.deps;
    const fetchFn = signInFetch(
      { url: issued.serverUrl, issuer: issued.issuer },
      lookup !== undefined ? { lookup } : {},
    );
    // Best effort: the tokens are gone from here whatever the authorization server says.
    void revoke(issued, tokens, fetchFn).catch(() => undefined);
  }
}
